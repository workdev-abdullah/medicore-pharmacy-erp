import mongoose, { type ClientSession, type Types } from 'mongoose';
import type { DisposalSourceState } from '@medicore/shared-types';
import { calculateWeightedAverageCost } from '@medicore/shared-utils';
import { AppError } from '../../shared/errors/AppError.js';
import { InventoryBatchModel, type IInventoryBatch } from './batch.model.js';
import { StockDisposalModel } from './disposal.model.js';
import { InventoryMovementModel } from './movement.model.js';
import { InventoryReservationModel } from './reservation.model.js';

export interface AllocatedBatchSlice {
  batch: IInventoryBatch;
  quantity: number;
}

export async function recordOpeningStock(params: {
  organizationId: Types.ObjectId | string;
  branchId: Types.ObjectId | string;
  productId: Types.ObjectId | string;
  manufacturerId: string;
  batchNumber: string;
  expiryDate: Date;
  quantity: number;
  unitCostPaise: number;
  mrpPaise: number;
  retailPricePaise: number;
  wholesalePricePaise: number;
  userId: Types.ObjectId | string;
  session: ClientSession;
}) {
  if (params.quantity <= 0) throw AppError.badRequest('Opening stock quantity must be > 0');

  const existing = await InventoryBatchModel.findOne({
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    manufacturerId: params.manufacturerId,
    batchNumber: params.batchNumber,
    expiryDate: params.expiryDate,
  }).session(params.session);

  if (existing) return existing;

  const [batch] = await InventoryBatchModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    manufacturerId: params.manufacturerId,
    batchNumber: params.batchNumber,
    expiryDate: params.expiryDate,
    purchasePricePaise: params.unitCostPaise,
    wacPaise: params.unitCostPaise,
    mrpPaise: params.mrpPaise,
    retailPricePaise: params.retailPricePaise,
    wholesalePricePaise: params.wholesalePricePaise,
    qtyOnHand: params.quantity,
  }], { session: params.session });

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    batchId: batch!._id,
    type: 'OPENING_STOCK',
    qtyOnHandDelta: params.quantity,
    unitCostPaise: params.unitCostPaise,
    reason: 'Initial opening stock',
    createdBy: params.userId,
  }], { session: params.session });

  return batch!;
}

export async function allocateAndDeductForSale(params: {
  organizationId: string;
  branchId: string;
  productId: string;
  batchId?: string;
  quantity: number;
  saleType: 'RETAIL' | 'WHOLESALE';
  userId: string;
  session: ClientSession;
}): Promise<AllocatedBatchSlice[]> {
  const now = new Date();
  const movementType = params.saleType === 'WHOLESALE' ? 'WHOLESALE_SALE' : 'RETAIL_SALE';

  if (params.batchId) {
    const updated = await InventoryBatchModel.findOneAndUpdate(
      {
        _id: params.batchId,
        organizationId: params.organizationId,
        branchId: params.branchId,
        productId: params.productId,
        expiryDate: { $gt: now },
        $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, params.quantity] },
      },
      { $inc: { qtyOnHand: -params.quantity } },
      { new: true, session: params.session }
    );

    if (!updated) {
      throw AppError.badRequest('Selected batch is invalid, expired, or has insufficient available (unreserved) stock');
    }

    await InventoryMovementModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      productId: params.productId,
      batchId: updated._id,
      type: movementType,
      qtyOnHandDelta: -params.quantity,
      unitCostPaise: updated.wacPaise,
      referenceType: 'SALE',
      createdBy: params.userId,
    }], { session: params.session });

    return [{ batch: updated, quantity: params.quantity }];
  }

  const candidates = await InventoryBatchModel.find({
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    expiryDate: { $gt: now },
    $expr: { $gt: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, 0] },
  })
    .sort({ expiryDate: 1 })
    .session(params.session);

  let remaining = params.quantity;
  const slices: AllocatedBatchSlice[] = [];

  for (const cand of candidates) {
    if (remaining <= 0) break;
    const avail = cand.qtyOnHand - cand.qtyReserved;
    const take = Math.min(avail, remaining);
    if (take <= 0) continue;

    const updated = await InventoryBatchModel.findOneAndUpdate(
      {
        _id: cand._id,
        organizationId: params.organizationId,
        branchId: params.branchId,
        expiryDate: { $gt: now },
        $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, take] },
      },
      { $inc: { qtyOnHand: -take } },
      { new: true, session: params.session }
    );
    if (!updated) throw AppError.conflict('Concurrent stock modification detected; please retry');

    await InventoryMovementModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      productId: params.productId,
      batchId: updated._id,
      type: movementType,
      qtyOnHandDelta: -take,
      unitCostPaise: updated.wacPaise,
      referenceType: 'SALE',
      createdBy: params.userId,
    }], { session: params.session });

    slices.push({ batch: updated, quantity: take });
    remaining -= take;
  }

  if (remaining > 0) {
    throw AppError.badRequest('Insufficient unexpired available stock for product');
  }

  return slices;
}

/**
 * Restores stock directly to original batch ONLY for pre-handover cancellations.
 */
export async function restockFromPreHandoverCancellation(params: {
  organizationId: string;
  branchId: string;
  productId: Types.ObjectId | string;
  batchId: Types.ObjectId | string;
  quantity: number;
  saleId: Types.ObjectId;
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  const updated = await InventoryBatchModel.findOneAndUpdate(
    { _id: params.batchId, organizationId: params.organizationId, branchId: params.branchId, productId: params.productId },
    { $inc: { qtyOnHand: params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.notFound('Original batch not found for cancellation restock');

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    batchId: updated._id,
    type: 'SALE_CANCELLATION_RESTOCK',
    qtyOnHandDelta: params.quantity,
    unitCostPaise: updated.wacPaise,
    referenceType: 'SALE_CANCELLATION',
    referenceId: params.saleId,
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });
  return updated;
}

/**
 * Physical customer returns ALWAYS enter quarantine by default (not sellable until inspected & released).
 */
export async function returnGoodsToQuarantine(params: {
  organizationId: string;
  branchId: string;
  productId: Types.ObjectId | string;
  batchId: Types.ObjectId | string;
  quantity: number;
  returnId: Types.ObjectId;
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  const updated = await InventoryBatchModel.findOneAndUpdate(
    { _id: params.batchId, organizationId: params.organizationId, branchId: params.branchId, productId: params.productId },
    { $inc: { qtyQuarantined: params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.notFound('Batch not found for return quarantine');

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    batchId: updated._id,
    type: 'SALES_RETURN_QUARANTINE',
    qtyQuarantinedDelta: params.quantity,
    unitCostPaise: updated.wacPaise,
    referenceType: 'SALE_RETURN',
    referenceId: params.returnId,
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });
  return updated;
}

export async function processQuarantineDisposition(params: {
  organizationId: string;
  branchId: string;
  batchId: string;
  quantity: number;
  action: 'RELEASE_TO_SELLABLE' | 'MARK_DAMAGED';
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  const now = new Date();
  if (params.action === 'RELEASE_TO_SELLABLE') {
    const updated = await InventoryBatchModel.findOneAndUpdate(
      {
        _id: params.batchId,
        organizationId: params.organizationId,
        branchId: params.branchId,
        qtyQuarantined: { $gte: params.quantity },
        expiryDate: { $gt: now },
      },
      { $inc: { qtyQuarantined: -params.quantity, qtyOnHand: params.quantity } },
      { new: true, session: params.session }
    );
    if (!updated) {
      throw AppError.badRequest('Batch has insufficient quarantined stock or is already expired and cannot be released');
    }

    await InventoryMovementModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      productId: updated.productId,
      batchId: updated._id,
      type: 'QUARANTINE_RELEASED',
      qtyQuarantinedDelta: -params.quantity,
      qtyOnHandDelta: params.quantity,
      unitCostPaise: updated.wacPaise,
      reason: params.reason,
      createdBy: params.userId,
    }], { session: params.session });
    return updated;
  }

  const updated = await InventoryBatchModel.findOneAndUpdate(
    { _id: params.batchId, organizationId: params.organizationId, branchId: params.branchId, qtyQuarantined: { $gte: params.quantity } },
    { $inc: { qtyQuarantined: -params.quantity, qtyDamaged: params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.badRequest('Insufficient quarantined stock');

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: updated.productId,
    batchId: updated._id,
    type: 'QUARANTINE_MARKED_DAMAGED',
    qtyQuarantinedDelta: -params.quantity,
    qtyDamagedDelta: params.quantity,
    unitCostPaise: updated.wacPaise,
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });
  return updated;
}

export async function receivePurchaseBatch(params: {
  organizationId: string;
  branchId: string;
  productId: string;
  manufacturerId: string;
  batchNumber: string;
  expiryDate: Date;
  quantity: number;
  unitCostPaise: number;
  mrpPaise: number;
  retailPricePaise: number;
  wholesalePricePaise: number;
  userId: string;
  session: ClientSession;
}) {
  let batch = await InventoryBatchModel.findOne({
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    manufacturerId: params.manufacturerId,
    batchNumber: params.batchNumber,
    expiryDate: params.expiryDate,
  }).session(params.session);

  if (!batch) {
    const [created] = await InventoryBatchModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      productId: params.productId,
      manufacturerId: params.manufacturerId,
      batchNumber: params.batchNumber,
      expiryDate: params.expiryDate,
      purchasePricePaise: params.unitCostPaise,
      wacPaise: params.unitCostPaise,
      mrpPaise: params.mrpPaise,
      retailPricePaise: params.retailPricePaise,
      wholesalePricePaise: params.wholesalePricePaise,
      qtyOnHand: params.quantity,
    }], { session: params.session });
    batch = created!;
  } else {
    batch.wacPaise = calculateWeightedAverageCost(batch.qtyOnHand, batch.wacPaise, params.quantity, params.unitCostPaise);
    batch.purchasePricePaise = params.unitCostPaise;
    batch.mrpPaise = params.mrpPaise;
    batch.qtyOnHand += params.quantity;
    await batch.save({ session: params.session });
  }

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    batchId: batch._id,
    type: 'PURCHASE_RECEIPT',
    qtyOnHandDelta: params.quantity,
    unitCostPaise: params.unitCostPaise,
    referenceType: 'PURCHASE',
    createdBy: params.userId,
  }], { session: params.session });

  return batch;
}

export async function reclassifyDamaged(params: {
  organizationId: string; branchId: string; batchId: string; quantity: number;
  reason: string; userId: string; session: ClientSession;
}) {
  const updated = await InventoryBatchModel.findOneAndUpdate(
    {
      _id: params.batchId,
      organizationId: params.organizationId,
      branchId: params.branchId,
      $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, params.quantity] },
    },
    { $inc: { qtyOnHand: -params.quantity, qtyDamaged: params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.badRequest('Insufficient available stock to mark as damaged');

  await InventoryMovementModel.create([{
    organizationId: params.organizationId, branchId: params.branchId,
    productId: updated.productId, batchId: updated._id,
    type: 'STOCK_MARKED_DAMAGED',
    qtyOnHandDelta: -params.quantity, qtyDamagedDelta: params.quantity,
    unitCostPaise: updated.wacPaise, reason: params.reason, createdBy: params.userId,
  }], { session: params.session });
  return updated;
}

/**
 * Creates an explicit immutable StockDisposal record linked to its InventoryMovement.
 */
export async function disposeStock(params: {
  organizationId: string;
  branchId: string;
  batchId: string;
  sourceState: DisposalSourceState;
  quantity: number;
  disposalMethod: string;
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  const field =
    params.sourceState === 'DAMAGED' ? 'qtyDamaged'
      : params.sourceState === 'EXPIRED' ? 'qtyExpired'
        : 'qtyQuarantined';

  const updated = await InventoryBatchModel.findOneAndUpdate(
    { _id: params.batchId, organizationId: params.organizationId, branchId: params.branchId, [field]: { $gte: params.quantity } },
    { $inc: { [field]: -params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.badRequest(`Insufficient ${params.sourceState.toLowerCase()} stock for disposal`);

  const movementType =
    params.sourceState === 'DAMAGED' ? 'DAMAGED_DISPOSAL'
      : params.sourceState === 'EXPIRED' ? 'EXPIRED_DISPOSAL'
        : 'QUARANTINE_DISPOSAL';

  const disposalId = new mongoose.Types.ObjectId();

  const [movement] = await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: updated.productId,
    batchId: updated._id,
    type: movementType,
    qtyDamagedDelta: params.sourceState === 'DAMAGED' ? -params.quantity : 0,
    qtyExpiredDelta: params.sourceState === 'EXPIRED' ? -params.quantity : 0,
    qtyQuarantinedDelta: params.sourceState === 'QUARANTINED' ? -params.quantity : 0,
    unitCostPaise: updated.wacPaise,
    referenceType: 'STOCK_DISPOSAL',
    referenceId: disposalId,
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });

  const [disposal] = await StockDisposalModel.create([{
    _id: disposalId,
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: updated.productId,
    batchId: updated._id,
    sourceState: params.sourceState,
    quantity: params.quantity,
    unitCostPaise: updated.wacPaise,
    totalLossPaise: updated.wacPaise * params.quantity,
    disposalMethod: params.disposalMethod,
    reason: params.reason,
    movementId: movement!._id,
    approvedBy: params.userId,
    createdBy: params.userId,
  }], { session: params.session });

  return { batch: updated, disposal: disposal! };
}

/**
 * Full Inventory Reservation Lifecycle (Section 7)
 */
export async function createReservation(params: {
  organizationId: string;
  branchId: string;
  productId: string;
  batchId: string;
  quantity: number;
  referenceType: 'ONLINE_ORDER' | 'WHOLESALE_ORDER' | 'MANUAL';
  referenceId?: string;
  customerId?: string;
  expiresInMinutes: number;
  userId: string;
  session: ClientSession;
}) {
  const now = new Date();
  const updated = await InventoryBatchModel.findOneAndUpdate(
    {
      _id: params.batchId,
      organizationId: params.organizationId,
      branchId: params.branchId,
      productId: params.productId,
      expiryDate: { $gt: now },
      $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, params.quantity] },
    },
    { $inc: { qtyReserved: params.quantity } },
    { new: true, session: params.session }
  );
  if (!updated) throw AppError.badRequest('Insufficient unexpired available stock to reserve');

  const [reservation] = await InventoryReservationModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: params.productId,
    batchId: updated._id,
    quantityReserved: params.quantity,
    quantityFulfilled: 0,
    quantityReleased: 0,
    status: 'ACTIVE',
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    customerId: params.customerId,
    expiresAt: new Date(now.getTime() + params.expiresInMinutes * 60_000),
    auditHistory: [{ action: 'CREATED', quantityDelta: params.quantity, actorUserId: params.userId as any, at: now }],
    createdBy: params.userId,
  }], { session: params.session });

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: updated.productId,
    batchId: updated._id,
    type: 'RESERVATION_CREATED',
    qtyReservedDelta: params.quantity,
    unitCostPaise: updated.wacPaise,
    referenceType: 'RESERVATION',
    referenceId: reservation!._id,
    createdBy: params.userId,
  }], { session: params.session });

  return reservation!;
}

export async function fulfillReservation(params: {
  organizationId: string;
  branchId: string;
  reservationId: string;
  quantity: number;
  userId: string;
  session: ClientSession;
}) {
  const reservation = await InventoryReservationModel.findOne({
    _id: params.reservationId,
    organizationId: params.organizationId,
    branchId: params.branchId,
    status: { $in: ['ACTIVE', 'PARTIALLY_FULFILLED'] },
  }).session(params.session);
  if (!reservation) throw AppError.notFound('Active reservation not found');

  const remaining = reservation.quantityReserved - reservation.quantityFulfilled - reservation.quantityReleased;
  if (params.quantity > remaining) {
    throw AppError.badRequest(`Cannot fulfill ${params.quantity}; only ${remaining} remaining in reservation`);
  }

  const updatedBatch = await InventoryBatchModel.findOneAndUpdate(
    {
      _id: reservation.batchId,
      organizationId: params.organizationId,
      branchId: params.branchId,
      expiryDate: { $gt: new Date() },
      qtyOnHand: { $gte: params.quantity },
      qtyReserved: { $gte: params.quantity },
    },
    { $inc: { qtyOnHand: -params.quantity, qtyReserved: -params.quantity } },
    { new: true, session: params.session }
  );
  if (!updatedBatch) throw AppError.badRequest('Batch expired or reserved stock unavailable for fulfillment');

  reservation.quantityFulfilled += params.quantity;
  const newRemaining = reservation.quantityReserved - reservation.quantityFulfilled - reservation.quantityReleased;
  reservation.status = newRemaining === 0 ? 'FULFILLED' : 'PARTIALLY_FULFILLED';
  reservation.auditHistory.push({
    action: newRemaining === 0 ? 'FULFILLED' : 'PARTIALLY_FULFILLED',
    quantityDelta: -params.quantity,
    actorUserId: params.userId as any,
    at: new Date(),
  });
  await reservation.save({ session: params.session });

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: reservation.productId,
    batchId: reservation.batchId,
    type: 'RESERVATION_FULFILLED',
    qtyOnHandDelta: -params.quantity,
    qtyReservedDelta: -params.quantity,
    unitCostPaise: updatedBatch.wacPaise,
    referenceType: 'RESERVATION',
    referenceId: reservation._id,
    createdBy: params.userId,
  }], { session: params.session });

  return reservation;
}

export async function cancelOrRejectReservation(params: {
  organizationId: string;
  branchId: string;
  reservationId: string;
  status: 'CANCELLED' | 'REJECTED';
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  const reservation = await InventoryReservationModel.findOne({
    _id: params.reservationId,
    organizationId: params.organizationId,
    branchId: params.branchId,
    status: { $in: ['ACTIVE', 'PARTIALLY_FULFILLED'] },
  }).session(params.session);
  if (!reservation) throw AppError.notFound('Active reservation not found');

  const releaseQty = reservation.quantityReserved - reservation.quantityFulfilled - reservation.quantityReleased;
  if (releaseQty <= 0) throw AppError.badRequest('Reservation has no remaining quantity to release');

  const updatedBatch = await InventoryBatchModel.findOneAndUpdate(
    { _id: reservation.batchId, organizationId: params.organizationId, branchId: params.branchId, qtyReserved: { $gte: releaseQty } },
    { $inc: { qtyReserved: -releaseQty } },
    { new: true, session: params.session }
  );
  if (!updatedBatch) throw AppError.conflict('Batch reserved quantity mismatch');

  reservation.quantityReleased += releaseQty;
  reservation.status = params.status;
  reservation.auditHistory.push({
    action: params.status,
    quantityDelta: -releaseQty,
    reason: params.reason,
    actorUserId: params.userId as any,
    at: new Date(),
  });
  await reservation.save({ session: params.session });

  await InventoryMovementModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    productId: reservation.productId,
    batchId: reservation.batchId,
    type: 'RESERVATION_RELEASED',
    qtyReservedDelta: -releaseQty,
    unitCostPaise: updatedBatch.wacPaise,
    referenceType: 'RESERVATION',
    referenceId: reservation._id,
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });

  return reservation;
}

/**
 * Section 7 Expiry Worker (ACID transaction):
 * 1. Releases any active/partially-fulfilled reservations for expired batches & records qtyReservedDelta.
 * 2. Also expires time-expired reservations on unexpired batches.
 * 3. Moves remaining qtyOnHand on expired batches into qtyExpired preserving all 5 state balances.
 */
export async function sweepExpiredBatches(params: {
  organizationId: string;
  branchId: string;
  userId: string;
  session: ClientSession;
}) {
  const now = new Date();
  let sweptBatches = 0;
  let expiredReservations = 0;

  // 1. Release time-expired reservations first
  const timedOutReservations = await InventoryReservationModel.find({
    organizationId: params.organizationId,
    branchId: params.branchId,
    status: { $in: ['ACTIVE', 'PARTIALLY_FULFILLED'] },
    expiresAt: { $lte: now },
  }).session(params.session);

  for (const resv of timedOutReservations) {
    const releaseQty = resv.quantityReserved - resv.quantityFulfilled - resv.quantityReleased;
    if (releaseQty > 0) {
      const batch = await InventoryBatchModel.findOneAndUpdate(
        { _id: resv.batchId, organizationId: params.organizationId, branchId: params.branchId, qtyReserved: { $gte: releaseQty } },
        { $inc: { qtyReserved: -releaseQty } },
        { new: true, session: params.session }
      );
      if (batch) {
        await InventoryMovementModel.create([{
          organizationId: params.organizationId,
          branchId: params.branchId,
          productId: resv.productId,
          batchId: resv.batchId,
          type: 'RESERVATION_RELEASED',
          qtyReservedDelta: -releaseQty,
          unitCostPaise: batch.wacPaise,
          referenceType: 'RESERVATION_EXPIRY',
          referenceId: resv._id,
          reason: 'Reservation TTL expired',
          createdBy: params.userId,
        }], { session: params.session });
      }
      resv.quantityReleased += releaseQty;
    }
    resv.status = 'EXPIRED';
    resv.auditHistory.push({ action: 'EXPIRED', quantityDelta: -releaseQty, reason: 'Reservation TTL expired', at: now });
    await resv.save({ session: params.session });
    expiredReservations += 1;
  }

  // 2. Sweep expired batches (release their active reservations + move onHand -> expired)
  const expiredBatchDocs = await InventoryBatchModel.find({
    organizationId: params.organizationId,
    branchId: params.branchId,
    expiryDate: { $lte: now },
    $or: [{ qtyOnHand: { $gt: 0 } }, { qtyReserved: { $gt: 0 } }],
  }).session(params.session);

  for (const batch of expiredBatchDocs) {
    const activeResvs = await InventoryReservationModel.find({
      organizationId: params.organizationId,
      branchId: params.branchId,
      batchId: batch._id,
      status: { $in: ['ACTIVE', 'PARTIALLY_FULFILLED'] },
    }).session(params.session);

    for (const resv of activeResvs) {
      const releaseQty = resv.quantityReserved - resv.quantityFulfilled - resv.quantityReleased;
      if (releaseQty > 0) {
        batch.qtyReserved = Math.max(0, batch.qtyReserved - releaseQty);
        resv.quantityReleased += releaseQty;
        await InventoryMovementModel.create([{
          organizationId: params.organizationId,
          branchId: params.branchId,
          productId: batch.productId,
          batchId: batch._id,
          type: 'RESERVATION_RELEASED',
          qtyReservedDelta: -releaseQty,
          unitCostPaise: batch.wacPaise,
          referenceType: 'BATCH_EXPIRY_SWEEP',
          referenceId: resv._id,
          reason: 'Batch expired; reservation cancelled automatically',
          createdBy: params.userId,
        }], { session: params.session });
      }
      resv.status = 'EXPIRED';
      resv.auditHistory.push({ action: 'EXPIRED_WITH_BATCH', quantityDelta: -releaseQty, reason: 'Batch expired', at: now });
      await resv.save({ session: params.session });
      expiredReservations += 1;
    }

    if (batch.qtyOnHand > 0) {
      const qty = batch.qtyOnHand;
      batch.qtyOnHand = 0;
      batch.qtyExpired += qty;
      await InventoryMovementModel.create([{
        organizationId: params.organizationId,
        branchId: params.branchId,
        productId: batch.productId,
        batchId: batch._id,
        type: 'EXPIRED_STOCK_SWEPT',
        qtyOnHandDelta: -qty,
        qtyExpiredDelta: qty,
        unitCostPaise: batch.wacPaise,
        reason: 'Automated expiry sweep',
        createdBy: params.userId,
      }], { session: params.session });
    }

    await batch.save({ session: params.session });
    sweptBatches += 1;
  }

  return { sweptCount: sweptBatches, expiredReservations };
}

export async function reconcileBatch(organizationId: string, branchId: string, batchId: string) {
  const batch = await InventoryBatchModel.findOne({ _id: batchId, organizationId, branchId }).lean();
  if (!batch) throw AppError.notFound('Batch not found');

  const agg = await InventoryMovementModel.aggregate([
    {
      $match: {
        organizationId: new mongoose.Types.ObjectId(organizationId),
        branchId: new mongoose.Types.ObjectId(branchId),
        batchId: new mongoose.Types.ObjectId(batchId),
      },
    },
    {
      $group: {
        _id: '$batchId',
        onHand: { $sum: '$qtyOnHandDelta' },
        reserved: { $sum: '$qtyReservedDelta' },
        quarantined: { $sum: '$qtyQuarantinedDelta' },
        damaged: { $sum: '$qtyDamagedDelta' },
        expired: { $sum: '$qtyExpiredDelta' },
      },
    },
  ]);

  const ledger = agg[0] ?? { onHand: 0, reserved: 0, quarantined: 0, damaged: 0, expired: 0 };
  const matches =
    batch.qtyOnHand === ledger.onHand &&
    batch.qtyReserved === ledger.reserved &&
    batch.qtyQuarantined === ledger.quarantined &&
    batch.qtyDamaged === ledger.damaged &&
    batch.qtyExpired === ledger.expired;

  return { matches, batch, ledger };
}

export async function transferStockBetweenBranches(params: {
  organizationId: string; sourceBranchId: string; destinationBranchId: string;
  batchId: string; quantity: number; reason: string; userId: string; session: ClientSession;
}) {
  if (params.sourceBranchId === params.destinationBranchId) throw AppError.badRequest('Source and destination branches must be different');
  const srcBatch = await InventoryBatchModel.findOneAndUpdate(
    { _id: params.batchId, organizationId: params.organizationId, branchId: params.sourceBranchId, expiryDate: { $gt: new Date() }, $expr: { $gte: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, params.quantity] } },
    { $inc: { qtyOnHand: -params.quantity } },
    { new: true, session: params.session }
  );
  if (!srcBatch) throw AppError.badRequest('Source batch invalid, expired, or insufficient available stock');

  const transferRef = new mongoose.Types.ObjectId();
  await InventoryMovementModel.create([{
    organizationId: params.organizationId, branchId: params.sourceBranchId, productId: srcBatch.productId, batchId: srcBatch._id,
    type: 'TRANSFER_OUT', qtyOnHandDelta: -params.quantity, unitCostPaise: srcBatch.wacPaise,
    referenceType: 'STOCK_TRANSFER', referenceId: transferRef, reason: params.reason, createdBy: params.userId,
  }], { session: params.session });

  let dstBatch = await InventoryBatchModel.findOne({
    organizationId: params.organizationId, branchId: params.destinationBranchId, productId: srcBatch.productId,
    manufacturerId: srcBatch.manufacturerId, batchNumber: srcBatch.batchNumber, expiryDate: srcBatch.expiryDate,
  }).session(params.session);

  if (!dstBatch) {
    const [created] = await InventoryBatchModel.create([{
      organizationId: params.organizationId, branchId: params.destinationBranchId, productId: srcBatch.productId,
      manufacturerId: srcBatch.manufacturerId, manufacturerName: srcBatch.manufacturerName, batchNumber: srcBatch.batchNumber,
      mfgDate: srcBatch.mfgDate, expiryDate: srcBatch.expiryDate, mfgLicenseNo: srcBatch.mfgLicenseNo,
      purchasePricePaise: srcBatch.wacPaise, wacPaise: srcBatch.wacPaise, mrpPaise: srcBatch.mrpPaise,
      retailPricePaise: srcBatch.retailPricePaise, wholesalePricePaise: srcBatch.wholesalePricePaise, qtyOnHand: params.quantity,
    }], { session: params.session });
    dstBatch = created!;
  } else {
    dstBatch.wacPaise = calculateWeightedAverageCost(dstBatch.qtyOnHand, dstBatch.wacPaise, params.quantity, srcBatch.wacPaise);
    dstBatch.qtyOnHand += params.quantity;
    await dstBatch.save({ session: params.session });
  }

  await InventoryMovementModel.create([{
    organizationId: params.organizationId, branchId: params.destinationBranchId, productId: srcBatch.productId, batchId: dstBatch._id,
    type: 'TRANSFER_IN', qtyOnHandDelta: params.quantity, unitCostPaise: srcBatch.wacPaise,
    referenceType: 'STOCK_TRANSFER', referenceId: transferRef, reason: params.reason, createdBy: params.userId,
  }], { session: params.session });

  return { transferId: transferRef, sourceBatch: srcBatch, destinationBatch: dstBatch };
}
