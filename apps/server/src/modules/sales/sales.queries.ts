import type { ClientSession, Types } from 'mongoose';
import { SaleModel, SaleReturnModel } from './sale.models.js';

export async function findOpenSalesForCustomer(organizationId: string, branchId: string, customerId: Types.ObjectId, session: ClientSession) {
  return SaleModel.find({
    organizationId,
    branchId,
    customerId,
    status: 'COMPLETED',
    dueAmountPaise: { $gt: 0 },
  }).sort({ createdAt: 1 }).session(session);
}

export async function findSaleByIdForCustomer(organizationId: string, branchId: string, customerId: Types.ObjectId, saleId: string, session: ClientSession) {
  return SaleModel.findOne({ _id: saleId, organizationId, branchId, customerId, status: 'COMPLETED' }).session(session);
}

export async function recordRefundLiabilitySettlementOnSale(saleId: Types.ObjectId, settledPaise: number, session: ClientSession) {
  await SaleModel.updateOne(
    { _id: saleId },
    { $inc: { refundedAmountPaise: settledPaise, refundLiabilityPaise: -settledPaise } },
    { session }
  );
}

export async function listCompletedSalesAndReturnsForPnl(organizationId: string, branchId: string) {
  const scope = { organizationId, branchId };
  const [sales, returns] = await Promise.all([
    SaleModel.find({ ...scope, status: 'COMPLETED' }).lean(),
    SaleReturnModel.find(scope).lean(),
  ]);
  return { sales, returns };
}
