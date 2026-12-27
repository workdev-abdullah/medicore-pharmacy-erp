import { Router } from 'express';
import { createPurchaseReturnSchema, createPurchaseSchema, createSupplierSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { findActiveProductForOrg } from '../catalog/catalog.queries.js';
import { recordPaymentAndAllocation } from '../finance/finance.service.js';
import { receivePurchaseBatch } from '../inventory/inventory.service.js';
import { allocateInvoiceNumber } from '../../shared/invoiceNumber.service.js';
import { InventoryBatchModel } from '../inventory/batch.model.js';
import { InventoryMovementModel } from '../inventory/movement.model.js';
import { getActiveOrgAndBranch } from '../org/org.queries.js';
import { PurchaseModel, PurchaseReturnModel, SupplierBranchBalanceModel, SupplierModel } from './purchase.models.js';
import { adjustSupplierBalances, findSupplierForOrg } from './purchase.queries.js';

export const purchasesRouter = Router();

purchasesRouter.get('/suppliers', authenticate, requirePermission('purchase.view'), async (req, res, next) => {
  try {
    const suppliers = await SupplierModel.find({ organizationId: req.auth!.organizationId, isActive: true }).sort({ name: 1 }).lean();
    res.json({ success: true, data: suppliers });
  } catch (err) { next(err); }
});

purchasesRouter.get('/suppliers/branch-balances', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const balances = await SupplierBranchBalanceModel.find({
      organizationId: req.auth!.organizationId,
      branchId: req.branchId,
    }).populate('supplierId', 'name phone gstin').lean();
    res.json({ success: true, data: balances });
  } catch (err) { next(err); }
});

purchasesRouter.post(
  '/suppliers',
  authenticate,
  requirePermission('purchase.create'),
  validateRequest({ body: createSupplierSchema }),
  async (req, res, next) => {
    try {
      const supplier = await SupplierModel.create({ ...req.body, organizationId: req.auth!.organizationId });
      res.status(201).json({ success: true, data: supplier });
    } catch (err) { next(err); }
  }
);

purchasesRouter.get('/', authenticate, requireBranchAccess, requirePermission('purchase.view'), async (req, res, next) => {
  try {
    const purchases = await PurchaseModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId })
      .populate('supplierId', 'name phone gstin').sort({ createdAt: -1 }).limit(50).lean();
    res.json({ success: true, data: purchases });
  } catch (err) { next(err); }
});

purchasesRouter.post(
  '/',
  authenticate,
  requireBranchAccess,
  requirePermission('purchase.create'),
  validateRequest({ body: createPurchaseSchema }),
  async (req, res, next) => {
    try {
      const out = await executeIdempotentTransaction({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        operation: 'PURCHASE_CREATE',
        key: req.headers['idempotency-key'] as string | undefined,
        required: true,
        payload: req.body,
        statusCodeOnSuccess: 201,
        work: async (session) => {
          const supplier = await findSupplierForOrg(req.auth!.organizationId, req.body.supplierId, session);
          if (!supplier) throw AppError.notFound('Supplier not found');

          let totalAmountPaise = 0;
          const builtItems = [];

          for (const item of req.body.items) {
            const product = await findActiveProductForOrg(req.auth!.organizationId, item.productId, session);
            if (!product) throw AppError.notFound(`Product ${item.productId} not found or inactive`);

            const lineTotalPaise = item.unitCostPaise * item.quantity;
            totalAmountPaise += lineTotalPaise;

            await receivePurchaseBatch({
              organizationId: req.auth!.organizationId,
              branchId: req.branchId!,
              productId: String(product._id),
              manufacturerId: item.manufacturerId ?? product.manufacturerId,
              batchNumber: item.batchNumber,
              expiryDate: new Date(item.expiryDate),
              quantity: item.quantity,
              unitCostPaise: item.unitCostPaise,
              mrpPaise: item.mrpPaise,
              retailPricePaise: item.retailPricePaise ?? product.defaultRetailPricePaise,
              wholesalePricePaise: item.wholesalePricePaise ?? product.defaultWholesalePricePaise,
              userId: req.auth!.userId,
              session,
            });

            builtItems.push({
              productId: product._id,
              productName: product.name,
              batchNumber: item.batchNumber,
              expiryDate: new Date(item.expiryDate),
              quantity: item.quantity,
              unitCostPaise: item.unitCostPaise,
              lineTotalPaise,
            });
          }

          const paidAmountPaise = req.body.paidAmountPaise ?? 0;
          if (paidAmountPaise > totalAmountPaise) {
            throw AppError.badRequest('paidAmountPaise cannot exceed purchase totalAmountPaise');
          }
          const dueAmountPaise = totalAmountPaise - paidAmountPaise;

          const [purchase] = await PurchaseModel.create([{
            organizationId: req.auth!.organizationId,
            branchId: req.branchId,
            supplierId: supplier._id,
            supplierInvoiceNo: req.body.supplierInvoiceNo,
            invoiceDate: req.body.invoiceDate ? new Date(req.body.invoiceDate) : new Date(),
            items: builtItems,
            totalAmountPaise,
            paidAmountPaise,
            dueAmountPaise,
            createdBy: req.auth!.userId,
          }], { session });

          if (dueAmountPaise > 0) {
            await adjustSupplierBalances({
              organizationId: req.auth!.organizationId,
              branchId: req.branchId!,
              supplierId: supplier._id as any,
              balanceDeltaPaise: dueAmountPaise,
              session,
            });
          }

          if (paidAmountPaise > 0) {
            await recordPaymentAndAllocation({
              organizationId: req.auth!.organizationId,
              branchId: req.branchId!,
              direction: 'OUT',
              entryType: 'PAYMENT',
              method: req.body.paymentMethod,
              amountPaise: paidAmountPaise,
              targetType: 'PURCHASE',
              targetId: purchase!._id as any,
              supplierId: supplier._id as any,
              userId: req.auth!.userId,
              session,
            });
          }

          await enqueueOutboxEvent({
            organizationId: req.auth!.organizationId,
            branchId: req.branchId,
            aggregateType: 'PURCHASE',
            aggregateId: purchase!._id as any,
            eventType: 'PURCHASE_RECEIVED',
            payload: { supplierInvoiceNo: purchase!.supplierInvoiceNo, totalAmountPaise },
          }, session);

          return purchase!;
        },
      });

      res.status(out.statusCode).json(out.body);
    } catch (err) { next(err); }
  }
);

purchasesRouter.post('/:purchaseId/returns', authenticate, requireBranchAccess, requirePermission('purchase.return'), validateRequest({ body: createPurchaseReturnSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: `PURCHASE_RETURN:${req.params.purchaseId}`,
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: async (session) => {
        const [purchase, { branch }] = await Promise.all([
          PurchaseModel.findOne({ _id: req.params.purchaseId, organizationId: req.auth!.organizationId, branchId: req.branchId }).session(session),
          getActiveOrgAndBranch(req.auth!.organizationId, req.branchId!, session),
        ]);
        if (!purchase || !branch) throw AppError.notFound('Purchase not found');
        let totalReturnPaise = 0; const returnItems = [];
        for (const item of req.body.items) {
          const orig = purchase.items.find((pi) => String(pi.productId) === item.productId && pi.batchNumber === item.batchNumber);
          if (!orig || item.quantity > orig.quantity) throw AppError.badRequest(`Invalid purchase return for batch ${item.batchNumber}`);
          const updatedBatch = await InventoryBatchModel.findOneAndUpdate(
            { organizationId: req.auth!.organizationId, branchId: req.branchId, productId: orig.productId, batchNumber: orig.batchNumber, $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, item.quantity] } },
            { $inc: { qtyOnHand: -item.quantity } }, { new: true, session }
          );
          if (!updatedBatch) throw AppError.badRequest(`Insufficient available stock in batch ${orig.batchNumber}`);
          await InventoryMovementModel.create([{ organizationId: req.auth!.organizationId, branchId: req.branchId, productId: orig.productId, batchId: updatedBatch._id, type: 'PURCHASE_RETURN', qtyOnHandDelta: -item.quantity, unitCostPaise: orig.unitCostPaise, referenceType: 'PURCHASE_RETURN', referenceId: purchase._id as any, reason: req.body.reason, createdBy: req.auth!.userId }], { session });
          const lineAmt = orig.unitCostPaise * item.quantity;
          totalReturnPaise += lineAmt;
          returnItems.push({ productId: orig.productId, productName: orig.productName, batchNumber: orig.batchNumber, quantity: item.quantity, unitCostPaise: orig.unitCostPaise, returnAmountPaise: lineAmt });
        }
        const debitNoteNumber = await allocateInvoiceNumber({ organizationId: req.auth!.organizationId, branchId: req.branchId!, branchCode: branch.code, docType: 'DEBIT_NOTE', session });
        const [prDoc] = await PurchaseReturnModel.create([{ organizationId: req.auth!.organizationId, branchId: req.branchId, purchaseId: purchase._id, supplierId: purchase.supplierId, debitNoteNumber, items: returnItems, totalReturnPaise, reason: req.body.reason, createdBy: req.auth!.userId }], { session });
        const dueReduction = Math.min(purchase.dueAmountPaise, totalReturnPaise);
        purchase.dueAmountPaise -= dueReduction;
        await purchase.save({ session });
        await adjustSupplierBalances({ organizationId: req.auth!.organizationId, branchId: req.branchId!, supplierId: purchase.supplierId as any, balanceDeltaPaise: -dueReduction, advanceDeltaPaise: Math.max(0, totalReturnPaise - dueReduction), session });
        await enqueueOutboxEvent({ organizationId: req.auth!.organizationId, branchId: req.branchId, aggregateType: 'PURCHASE_RETURN', aggregateId: prDoc!._id as any, eventType: 'PURCHASE_RETURNED', payload: { debitNoteNumber, totalReturnPaise } }, session);
        return prDoc!;
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});
