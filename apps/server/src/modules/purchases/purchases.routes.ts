import { Router } from 'express';
import { createPurchaseReturnSchema, createPurchaseSchema, createSupplierSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { findActiveProductForOrg } from '../catalog/catalog.queries.js';
import { ProductModel } from '../catalog/product.model.js';
import { recordPaymentAndAllocation } from '../finance/finance.service.js';
import { receivePurchaseBatch } from '../inventory/inventory.service.js';
import { allocateInvoiceNumber } from '../../shared/invoiceNumber.service.js';
import { InventoryBatchModel } from '../inventory/batch.model.js';
import { InventoryMovementModel } from '../inventory/movement.model.js';
import { getActiveOrgAndBranch } from '../org/org.queries.js';
import { SaleModel } from '../sales/sale.models.js';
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

purchasesRouter.get('/reorder-suggestions', authenticate, requireBranchAccess, requirePermission('purchase.view'), async (req, res, next) => {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
    const orgId = req.auth!.organizationId;
    const branchId = req.branchId!;

    const [products, batches, recentSales, recentPurchases] = await Promise.all([
      ProductModel.find({ organizationId: orgId, isActive: true }).lean(),
      InventoryBatchModel.find({ organizationId: orgId, branchId }).lean(),
      SaleModel.find({
        organizationId: orgId,
        branchId,
        status: 'COMPLETED',
        createdAt: { $gte: thirtyDaysAgo },
      })
        .select('items')
        .lean(),
      PurchaseModel.find({ organizationId: orgId, branchId })
        .sort({ createdAt: -1 })
        .limit(200)
        .populate('supplierId', 'name phone')
        .lean(),
    ]);

    const usableStockMap = new Map<string, number>();
    for (const b of batches) {
      const pid = String(b.productId);
      const isNotExpired = !b.expiryDate || new Date(b.expiryDate) > now;
      if (isNotExpired && b.qtyOnHand > 0) {
        usableStockMap.set(pid, (usableStockMap.get(pid) ?? 0) + b.qtyOnHand);
      }
    }

    const sold30dMap = new Map<string, number>();
    for (const s of recentSales) {
      for (const it of s.items ?? []) {
        const pid = String(it.productId);
        sold30dMap.set(pid, (sold30dMap.get(pid) ?? 0) + Number(it.quantity ?? 0));
      }
    }

    const lastPurchaseMap = new Map<
      string,
      { supplierId: string; supplierName: string; supplierPhone: string; lastUnitCostPaise: number }
    >();
    for (const p of recentPurchases) {
      const sup = p.supplierId as any;
      const supId = sup?._id ? String(sup._id) : String(p.supplierId ?? '');
      const supName = String(sup?.name ?? '');
      const supPhone = String(sup?.phone ?? '');
      for (const it of p.items ?? []) {
        const pid = String(it.productId);
        if (!lastPurchaseMap.has(pid)) {
          lastPurchaseMap.set(pid, {
            supplierId: supId,
            supplierName: supName,
            supplierPhone: supPhone,
            lastUnitCostPaise: Number(it.unitCostPaise ?? 0),
          });
        }
      }
    }

    const priorityRank: Record<string, number> = {
      OUT_OF_STOCK: 0,
      LOW_STOCK: 1,
      FAST_MOVING: 2,
    };

    const suggestions = [];
    for (const prod of products as any[]) {
      const pid = String(prod._id);
      const onHand = usableStockMap.get(pid) ?? 0;
      const reorderLevel = Number(prod.reorderLevel ?? 10);
      const sold30d = sold30dMap.get(pid) ?? 0;
      const dailyAvg = sold30d / 30;
      const daysOfCover = dailyAvg > 0 ? Math.floor(onHand / dailyAvg) : null;

      let priority: 'OUT_OF_STOCK' | 'LOW_STOCK' | 'FAST_MOVING' | null = null;
      if (onHand <= 0 && (reorderLevel > 0 || sold30d > 0)) {
        priority = 'OUT_OF_STOCK';
      } else if (onHand <= reorderLevel) {
        priority = 'LOW_STOCK';
      } else if (sold30d > 0 && daysOfCover !== null && daysOfCover <= 14) {
        priority = 'FAST_MOVING';
      }

      if (!priority) continue;

      const targetStock = Math.max(reorderLevel * 2, Math.ceil(sold30d * 1.2), 10);
      const suggestedQty = Math.max(1, targetStock - onHand);
      const lastPurchase = lastPurchaseMap.get(pid);
      const fallbackCostPaise = Math.round((prod.defaultWholesalePricePaise ?? prod.mrpPaise ?? 0) * 0.85);
      const estimatedUnitCostPaise = lastPurchase?.lastUnitCostPaise ?? fallbackCostPaise;

      suggestions.push({
        productId: pid,
        name: prod.name,
        sku: prod.sku ?? '',
        packSize: prod.packSize ?? prod.unit ?? '',
        onHand,
        reorderLevel,
        sold30d,
        daysOfCover,
        priority,
        suggestedQty,
        estimatedUnitCostPaise,
        mrpPaise: Number(prod.mrpPaise ?? 0),
        lastSupplierId: lastPurchase?.supplierId ?? '',
        lastSupplierName: lastPurchase?.supplierName ?? '',
        lastSupplierPhone: lastPurchase?.supplierPhone ?? '',
      });
    }

    suggestions.sort((a, b) => {
      const pa = priorityRank[a.priority] ?? 9;
      const pb = priorityRank[b.priority] ?? 9;
      if (pa !== pb) return pa - pb;
      return b.sold30d - a.sold30d || a.onHand - b.onHand;
    });

    res.json({ success: true, data: suggestions });
  } catch (err) {
    next(err);
  }
});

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