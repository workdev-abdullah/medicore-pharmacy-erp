import mongoose from 'mongoose';
import { Router } from 'express';
import {
  adjustStockSchema, cancelReservationSchema, createManufacturerSchema, createProductSchema,
  createReservationSchema, disposeStockSchema, fulfillReservationSchema, quarantineDispositionSchema,
  transferStockSchema, updateProductSchema,
} from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { runInTransaction } from '../../shared/transaction.js';
import { ManufacturerModel, ProductModel } from '../catalog/product.model.js';
import { findActiveBranchForTenant } from '../org/org.queries.js';
import { InventoryBatchModel } from './batch.model.js';
import { StockDisposalModel } from './disposal.model.js';
import {
  cancelOrRejectReservation, createReservation, disposeStock, fulfillReservation,
  processQuarantineDisposition, receivePurchaseBatch, reconcileBatch, sweepExpiredBatches,
  transferStockBetweenBranches,
} from './inventory.service.js';
import { InventoryMovementModel } from './movement.model.js';
import { InventoryReservationModel } from './reservation.model.js';

export const catalogRouter = Router();
export const inventoryRouter = Router();

catalogRouter.get('/products', authenticate, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId };
    if (req.query.includeInactive !== 'true') filter.isActive = true;
    if (search) filter.$or = [{ name: { $regex: search, $options: 'i' } }, { genericName: { $regex: search, $options: 'i' } }, { sku: { $regex: search, $options: 'i' } }, { barcode: { $regex: search, $options: 'i' } }];
    res.json({ success: true, data: await ProductModel.find(filter).sort({ name: 1 }).lean() });
  } catch (err) { next(err); }
});

catalogRouter.post('/products', authenticate, requirePermission('inventory.adjust'), validateRequest({ body: createProductSchema }), async (req, res, next) => {
  try {
    const exists = await ProductModel.findOne({ organizationId: req.auth!.organizationId, sku: req.body.sku });
    if (exists) throw AppError.conflict(`SKU ${req.body.sku} already exists`);
    const product = await ProductModel.create({ ...req.body, organizationId: req.auth!.organizationId });
    res.status(201).json({ success: true, data: product });
  } catch (err) { next(err); }
});

catalogRouter.patch('/products/:productId', authenticate, requirePermission('inventory.adjust'), validateRequest({ body: updateProductSchema }), async (req, res, next) => {
  try {
    const product = await ProductModel.findOneAndUpdate({ _id: req.params.productId, organizationId: req.auth!.organizationId }, { $set: req.body }, { new: true }).lean();
    if (!product) throw AppError.notFound('Product not found');
    res.json({ success: true, data: product });
  } catch (err) { next(err); }
});

catalogRouter.get('/categories', authenticate, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const categories = await ProductModel.distinct('category', { organizationId: req.auth!.organizationId });
    res.json({ success: true, data: categories.sort() });
  } catch (err) { next(err); }
});

catalogRouter.get('/manufacturers', authenticate, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    res.json({ success: true, data: await ManufacturerModel.find({ organizationId: req.auth!.organizationId, isActive: true }).sort({ name: 1 }).lean() });
  } catch (err) { next(err); }
});

catalogRouter.post('/manufacturers', authenticate, requirePermission('inventory.adjust'), validateRequest({ body: createManufacturerSchema }), async (req, res, next) => {
  try {
    res.status(201).json({ success: true, data: await ManufacturerModel.create({ ...req.body, organizationId: req.auth!.organizationId }) });
  } catch (err) { next(err); }
});

inventoryRouter.get('/batches', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const batches = await InventoryBatchModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId })
      .populate('productId', 'name genericName strengthFormulation sku barcode hsnSacCode taxRateBps classification scheduleFlags prescriptionRequired separateH1RegisterRequired scheduleXDuplicateRetentionRequired ndpsControlled regulatoryVerified reorderLevel manufacturerId manufacturer')
      .sort({ expiryDate: 1 }).lean();
    res.json({ success: true, data: batches });
  } catch (err) { next(err); }
});

inventoryRouter.get('/movements', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    if (req.query.batchId) filter.batchId = req.query.batchId;
    const movements = await InventoryMovementModel.find(filter)
      .populate('productId', 'name sku').populate('batchId', 'batchNumber expiryDate')
      .sort({ createdAt: -1 }).limit(200).lean();
    res.json({ success: true, data: movements });
  } catch (err) { next(err); }
});

inventoryRouter.get('/alerts', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const in90Days = new Date(Date.now() + 90 * 86400000);
    const nearExpiry = await InventoryBatchModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId, qtyOnHand: { $gt: 0 }, expiryDate: { $lte: in90Days } })
      .populate('productId', 'name sku').sort({ expiryDate: 1 }).lean();
    const products = await ProductModel.find({ organizationId: req.auth!.organizationId, isActive: true }).lean();
    const stockAgg = await InventoryBatchModel.aggregate([
      { $match: { organizationId: new mongoose.Types.ObjectId(req.auth!.organizationId), branchId: new mongoose.Types.ObjectId(req.branchId!) } },
      { $group: { _id: '$productId', totalOnHand: { $sum: '$qtyOnHand' } } },
    ]);
    const stockMap = new Map(stockAgg.map((s) => [String(s._id), s.totalOnHand as number]));
    const lowStock = products.map((p) => ({ productId: p._id, name: p.name, sku: p.sku, onHand: stockMap.get(String(p._id)) ?? 0, reorderLevel: p.reorderLevel })).filter((p) => p.onHand <= p.reorderLevel);
    res.json({ success: true, data: { nearExpiry, lowStock } });
  } catch (err) { next(err); }
});

inventoryRouter.post('/adjust', authenticate, requireBranchAccess, requirePermission('inventory.adjust'), validateRequest({ body: adjustStockSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: 'INVENTORY_ADJUST',
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 200,
      work: async (session) => {
        const product = await ProductModel.findOne({ _id: req.body.productId, organizationId: req.auth!.organizationId }).session(session);
        if (!product) throw AppError.notFound('Product not found');
        const expiryDate = new Date(req.body.expiryDate);
        const manufacturerId = req.body.manufacturerId ?? product.manufacturerId;
        if (req.body.qtyDelta > 0) {
          return receivePurchaseBatch({
            organizationId: req.auth!.organizationId, branchId: req.branchId!, productId: String(product._id),
            manufacturerId, batchNumber: req.body.batchNumber, expiryDate, quantity: req.body.qtyDelta,
            unitCostPaise: req.body.unitCostPaise ?? product.defaultWholesalePricePaise, mrpPaise: req.body.mrpPaise ?? product.mrpPaise,
            retailPricePaise: product.defaultRetailPricePaise, wholesalePricePaise: product.defaultWholesalePricePaise, userId: req.auth!.userId, session,
          });
        }
        const absQty = Math.abs(req.body.qtyDelta);
        const updated = await InventoryBatchModel.findOneAndUpdate(
          { organizationId: req.auth!.organizationId, branchId: req.branchId, productId: product._id, manufacturerId, batchNumber: req.body.batchNumber, expiryDate, $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, absQty] } },
          { $inc: { qtyOnHand: -absQty } }, { new: true, session }
        );
        if (!updated) throw AppError.badRequest('Insufficient available stock for negative adjustment');
        await InventoryMovementModel.create([{
          organizationId: req.auth!.organizationId, branchId: req.branchId, productId: product._id, batchId: updated._id,
          type: 'AUTHORIZED_ADJUSTMENT', qtyOnHandDelta: -absQty, unitCostPaise: updated.wacPaise, reason: req.body.reason, createdBy: req.auth!.userId,
        }], { session });
        return updated;
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.post('/transfers', authenticate, requireBranchAccess, requirePermission('inventory.transfer'), validateRequest({ body: transferStockSchema }), async (req, res, next) => {
  try {
    const destBranch = await findActiveBranchForTenant(req.auth!.organizationId, req.body.destinationBranchId);
    if (!destBranch) throw AppError.forbidden('Destination branch does not exist or belongs to another organization');
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: 'STOCK_TRANSFER',
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: async (session) => {
        const result = await transferStockBetweenBranches({
          organizationId: req.auth!.organizationId, sourceBranchId: req.branchId!, destinationBranchId: req.body.destinationBranchId,
          batchId: req.body.batchId, quantity: req.body.quantity, reason: req.body.reason, userId: req.auth!.userId, session,
        });
        await enqueueOutboxEvent({
          organizationId: req.auth!.organizationId, branchId: req.branchId, aggregateType: 'STOCK_TRANSFER',
          aggregateId: result.transferId, eventType: 'STOCK_TRANSFERRED',
          payload: { fromBranchId: req.branchId, toBranchId: req.body.destinationBranchId, quantity: req.body.quantity },
        }, session);
        return result;
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.get('/reservations', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await InventoryReservationModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId }).sort({ createdAt: -1 }).limit(100).lean() }); } catch (err) { next(err); }
});

inventoryRouter.post('/reservations', authenticate, requireBranchAccess, requirePermission('inventory.adjust'), validateRequest({ body: createReservationSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: 'RESERVATION_CREATE',
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: (session) => createReservation({ organizationId: req.auth!.organizationId, branchId: req.branchId!, ...req.body, userId: req.auth!.userId, session }),
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.post('/reservations/:reservationId/fulfill', authenticate, requireBranchAccess, requirePermission('inventory.adjust'), validateRequest({ body: fulfillReservationSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: `RESERVATION_FULFILL:${req.params.reservationId}`,
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 200,
      work: (session) => fulfillReservation({ organizationId: req.auth!.organizationId, branchId: req.branchId!, reservationId: String(req.params.reservationId), quantity: req.body.quantity, userId: req.auth!.userId, session }),
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.post('/reservations/:reservationId/cancel', authenticate, requireBranchAccess, requirePermission('inventory.adjust'), validateRequest({ body: cancelReservationSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: `RESERVATION_CANCEL:${req.params.reservationId}`,
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 200,
      work: (session) => cancelOrRejectReservation({ organizationId: req.auth!.organizationId, branchId: req.branchId!, reservationId: String(req.params.reservationId), status: req.body.status, reason: req.body.reason, userId: req.auth!.userId, session }),
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.post('/quarantine/dispose', authenticate, requireBranchAccess, requirePermission('inventory.quarantine.release'), validateRequest({ body: quarantineDispositionSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: 'QUARANTINE_DISPOSITION',
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 200,
      work: (session) => processQuarantineDisposition({ organizationId: req.auth!.organizationId, branchId: req.branchId!, ...req.body, userId: req.auth!.userId, session }),
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.get('/disposals', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await StockDisposalModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId }).sort({ createdAt: -1 }).limit(100).lean() }); } catch (err) { next(err); }
});

inventoryRouter.post('/disposals', authenticate, requireBranchAccess, requirePermission('inventory.dispose'), validateRequest({ body: disposeStockSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: 'STOCK_DISPOSAL',
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: async (session) => {
        const result = await disposeStock({ organizationId: req.auth!.organizationId, branchId: req.branchId!, ...req.body, userId: req.auth!.userId, session });
        await enqueueOutboxEvent({ organizationId: req.auth!.organizationId, branchId: req.branchId, aggregateType: 'STOCK_DISPOSAL', aggregateId: result.disposal._id as any, eventType: 'STOCK_DISPOSED', payload: { sourceState: req.body.sourceState, quantity: req.body.quantity } }, session);
        return result;
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

inventoryRouter.post('/sweep-expired', authenticate, requireBranchAccess, requirePermission('inventory.adjust'), async (req, res, next) => {
  try {
    const result = await runInTransaction((session) => sweepExpiredBatches({ organizationId: req.auth!.organizationId, branchId: req.branchId!, userId: req.auth!.userId, session }));
    res.json({ success: true, data: result });
  } catch (err) { next(err); }
});

inventoryRouter.get('/reconcile/:batchId', authenticate, requireBranchAccess, requirePermission('inventory.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await reconcileBatch(req.auth!.organizationId, req.branchId!, String(req.params.batchId)) }); } catch (err) { next(err); }
});
