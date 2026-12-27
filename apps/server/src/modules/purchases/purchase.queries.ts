import type { ClientSession, Types } from 'mongoose';
import { AppError } from '../../shared/errors/AppError.js';
import { PurchaseModel, SupplierBranchBalanceModel, SupplierModel } from './purchase.models.js';

export async function findSupplierForOrg(organizationId: string, supplierId: string, session?: ClientSession) {
  const q = SupplierModel.findOne({ _id: supplierId, organizationId });
  if (session) q.session(session);
  return q;
}

export async function findOpenPurchasesForSupplier(organizationId: string, branchId: string, supplierId: Types.ObjectId, session: ClientSession) {
  return PurchaseModel.find({
    organizationId,
    branchId,
    supplierId,
    dueAmountPaise: { $gt: 0 },
  }).sort({ createdAt: 1 }).session(session);
}

export async function findPurchaseByIdForSupplier(organizationId: string, branchId: string, supplierId: Types.ObjectId, purchaseId: string, session: ClientSession) {
  return PurchaseModel.findOne({ _id: purchaseId, organizationId, branchId, supplierId }).session(session);
}

export async function adjustSupplierBalances(params: {
  organizationId: string;
  branchId: string;
  supplierId: Types.ObjectId | string;
  balanceDeltaPaise?: number;
  advanceDeltaPaise?: number;
  session: ClientSession;
}) {
  const supplier = await SupplierModel.findOne({ _id: params.supplierId, organizationId: params.organizationId }).session(params.session);
  if (!supplier) throw AppError.notFound('Supplier not found');

  const balDelta = params.balanceDeltaPaise ?? 0;
  const advDelta = params.advanceDeltaPaise ?? 0;
  supplier.balancePaise = Math.max(0, supplier.balancePaise + balDelta);
  supplier.advanceBalancePaise = Math.max(0, supplier.advanceBalancePaise + advDelta);
  await supplier.save({ session: params.session });

  const bBal = await SupplierBranchBalanceModel.findOne({
    organizationId: params.organizationId,
    branchId: params.branchId,
    supplierId: supplier._id,
  }).session(params.session);

  if (!bBal) {
    await SupplierBranchBalanceModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      supplierId: supplier._id,
      balancePaise: Math.max(0, balDelta),
      advanceBalancePaise: Math.max(0, advDelta),
    }], { session: params.session });
  } else {
    bBal.balancePaise = Math.max(0, bBal.balancePaise + balDelta);
    bBal.advanceBalancePaise = Math.max(0, bBal.advanceBalancePaise + advDelta);
    await bBal.save({ session: params.session });
  }
  return supplier;
}
