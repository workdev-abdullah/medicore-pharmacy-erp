import type { ClientSession, Types } from 'mongoose';
import type { PaymentMethod } from '@medicore/shared-types';
import { AppError } from '../../shared/errors/AppError.js';
import { PaymentAllocationModel } from '../finance/finance.models.js';
import { recordPaymentAndAllocation } from '../finance/finance.service.js';
import { SaleModel } from '../sales/sale.models.js';
import { WholesaleBuyerBranchBalanceModel, WholesaleBuyerModel, WholesalePriceListModel, type IWholesaleBuyer } from './wholesale.models.js';

export async function findWholesaleBuyerForOrg(organizationId: string, buyerId: string, session?: ClientSession) {
  const q = WholesaleBuyerModel.findOne({ _id: buyerId, organizationId, isActive: true });
  if (session) q.session(session);
  return q;
}

export function assertWholesaleBuyerLicenseValid(buyer: IWholesaleBuyer, requiresDrugLicense: boolean): void {
  if (!requiresDrugLicense) return;
  if (buyer.licenseVerificationStatus !== 'VERIFIED') {
    throw AppError.forbidden(`Wholesale buyer ${buyer.businessName} drug licence status is ${buyer.licenseVerificationStatus}; must be VERIFIED before regulated supply`);
  }
  const hasValid = buyer.drugLicenses.some((lic) => new Date(lic.validUntil).getTime() > Date.now());
  if (!hasValid) throw AppError.forbidden(`Wholesale buyer ${buyer.businessName} has no active, unexpired drug licence on file`);
}

export async function resolveWholesalePrice(params: {
  organizationId: string; buyerId: Types.ObjectId | string; productId: Types.ObjectId | string;
  quantity: number; fallbackBatchWholesalePricePaise: number; session?: ClientSession;
}): Promise<{ unitPricePaise: number; appliedPriceListName?: string }> {
  const q = WholesalePriceListModel.find({
    organizationId: params.organizationId, isActive: true,
    $or: [{ buyerId: params.buyerId }, { buyerId: { $exists: false } }, { buyerId: null }],
  });
  if (params.session) q.session(params.session);
  const lists = (await q.lean()).sort((a, b) => (b.buyerId ? 1 : 0) - (a.buyerId ? 1 : 0));

  for (const list of lists) {
    const entry = list.items.find((i) => String(i.productId) === String(params.productId));
    if (!entry) continue;
    if (params.quantity < entry.minOrderQty) {
      throw AppError.badRequest(`Wholesale minimum order quantity (MOQ) is ${entry.minOrderQty} under "${list.name}"`);
    }
    let unitPricePaise = entry.unitPricePaise;
    const tier = (entry.tiers ?? []).filter((t) => params.quantity >= t.minQty).sort((a, b) => b.minQty - a.minQty)[0];
    if (tier) unitPricePaise = tier.unitPricePaise;
    return { unitPricePaise, appliedPriceListName: list.name };
  }
  return { unitPricePaise: params.fallbackBatchWholesalePricePaise };
}

export async function adjustWholesaleBuyerBalances(params: {
  organizationId: string; branchId: string; buyerId: Types.ObjectId | string;
  creditDeltaPaise?: number; advanceDeltaPaise?: number; enforceCreditLimit?: boolean; session: ClientSession;
}) {
  const buyer = await WholesaleBuyerModel.findOne({ _id: params.buyerId, organizationId: params.organizationId }).session(params.session);
  if (!buyer) throw AppError.notFound('Wholesale buyer not found');
  const creditDelta = params.creditDeltaPaise ?? 0;
  const advanceDelta = params.advanceDeltaPaise ?? 0;
  if (params.enforceCreditLimit && creditDelta > 0 && buyer.creditBalancePaise + creditDelta > buyer.creditLimitPaise) {
    throw AppError.badRequest(`Wholesale credit limit exceeded for ${buyer.businessName}`);
  }
  buyer.creditBalancePaise = Math.max(0, buyer.creditBalancePaise + creditDelta);
  buyer.advanceBalancePaise = Math.max(0, buyer.advanceBalancePaise + advanceDelta);
  await buyer.save({ session: params.session });

  const bBal = await WholesaleBuyerBranchBalanceModel.findOne({ organizationId: params.organizationId, branchId: params.branchId, buyerId: buyer._id }).session(params.session);
  if (!bBal) {
    await WholesaleBuyerBranchBalanceModel.create([{ organizationId: params.organizationId, branchId: params.branchId, buyerId: buyer._id, creditBalancePaise: Math.max(0, creditDelta), advanceBalancePaise: Math.max(0, advanceDelta) }], { session: params.session });
  } else {
    bBal.creditBalancePaise = Math.max(0, bBal.creditBalancePaise + creditDelta);
    bBal.advanceBalancePaise = Math.max(0, bBal.advanceBalancePaise + advanceDelta);
    await bBal.save({ session: params.session });
  }
  return buyer;
}

export async function collectWholesaleBuyerPayment(params: {
  organizationId: string; branchId: string; buyerId: string; method: PaymentMethod;
  amountPaise: number; allowAdvance: boolean; userId: string; session: ClientSession;
}) {
  const buyer = await findWholesaleBuyerForOrg(params.organizationId, params.buyerId, params.session);
  if (!buyer) throw AppError.notFound('Wholesale buyer not found');
  const openSales = await SaleModel.find({
    organizationId: params.organizationId, branchId: params.branchId,
    wholesaleBuyerId: buyer._id, saleType: 'WHOLESALE', status: 'COMPLETED', dueAmountPaise: { $gt: 0 },
  }).sort({ createdAt: 1 }).session(params.session);

  let remaining = params.amountPaise;
  const allocations: Array<{ saleId: Types.ObjectId; amountPaise: number }> = [];
  for (const sale of openSales) {
    if (remaining <= 0) break;
    const take = Math.min(sale.dueAmountPaise, remaining);
    sale.paidAmountPaise += take; sale.dueAmountPaise -= take;
    await sale.save({ session: params.session });
    allocations.push({ saleId: sale._id as Types.ObjectId, amountPaise: take });
    remaining -= take;
  }
  if (remaining > 0 && !params.allowAdvance) throw AppError.badRequest(`Payment exceeds wholesale buyer dues by ${remaining} paise`);

  const settledTotal = params.amountPaise - remaining;
  if (settledTotal > 0) {
    const payment = await recordPaymentAndAllocation({
      organizationId: params.organizationId, branchId: params.branchId, direction: 'IN', entryType: 'PAYMENT',
      method: params.method, amountPaise: settledTotal, userId: params.userId, session: params.session,
    });
    for (const a of allocations) {
      await PaymentAllocationModel.create([{ organizationId: params.organizationId, branchId: params.branchId, paymentId: payment._id, targetType: 'SALE', targetId: a.saleId, allocatedPaise: a.amountPaise, createdBy: params.userId }], { session: params.session });
    }
  }
  if (remaining > 0 && params.allowAdvance) {
    await recordPaymentAndAllocation({
      organizationId: params.organizationId, branchId: params.branchId, direction: 'IN', entryType: 'ADVANCE',
      method: params.method, amountPaise: remaining, userId: params.userId, session: params.session,
    });
  }
  const updated = await adjustWholesaleBuyerBalances({
    organizationId: params.organizationId, branchId: params.branchId, buyerId: buyer._id as Types.ObjectId,
    creditDeltaPaise: -settledTotal, advanceDeltaPaise: remaining, session: params.session,
  });
  return { buyer: { id: String(updated._id), businessName: updated.businessName, creditBalancePaise: updated.creditBalancePaise, advanceBalancePaise: updated.advanceBalancePaise }, settledTotalPaise: settledTotal, advanceRecordedPaise: remaining, allocations };
}
