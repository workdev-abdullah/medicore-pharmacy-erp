import type { ClientSession, Types } from 'mongoose';
import { normalizePhoneNumber } from '@medicore/shared-utils';
import { AppError } from '../../shared/errors/AppError.js';
import { CustomerBranchBalanceModel, CustomerModel } from './customer.model.js';

export async function findCustomerForOrg(organizationId: string, customerId: string, session?: ClientSession) {
  const q = CustomerModel.findOne({ _id: customerId, organizationId, isActive: true });
  if (session) q.session(session);
  return q;
}

/**
 * Resolves customer for the locked 2-field retail counter:
 * - If customerId is provided -> loads that exact customer.
 * - Else if customerName + customerPhone are provided -> matches ONLY exact (name + normalized phone)
 *   case-insensitively, or creates a NEW distinct customer record.
 * - NEVER merges two different family members who share a mobile number!
 */
export async function resolveOrCreateRetailCustomer(params: {
  organizationId: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  defaultStateCode: string;
  session: ClientSession;
}) {
  if (params.customerId) {
    const existing = await CustomerModel.findOne({
      _id: params.customerId,
      organizationId: params.organizationId,
      isActive: true,
    }).session(params.session);
    if (!existing) throw AppError.notFound('Customer not found');
    return existing;
  }

  if (!params.customerName || !params.customerPhone) {
    return null;
  }

  const normalizedPhone = normalizePhoneNumber(params.customerPhone);
  const trimmedName = params.customerName.trim();

  // Exact same person check (same name AND same phone) — never match on phone alone!
  const exactMatch = await CustomerModel.findOne({
    organizationId: params.organizationId,
    phoneNormalized: normalizedPhone,
    name: { $regex: `^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    isActive: true,
  }).session(params.session);

  if (exactMatch) return exactMatch;

  const [created] = await CustomerModel.create([{
    organizationId: params.organizationId,
    name: trimmedName,
    type: 'RETAIL',
    phoneNormalized: normalizedPhone,
    stateCode: params.defaultStateCode,
    creditLimitPaise: 0,
  }], { session: params.session });

  return created!;
}

export async function adjustCustomerBalances(params: {
  organizationId: string;
  branchId: string;
  customerId: Types.ObjectId | string;
  creditDeltaPaise?: number;
  advanceDeltaPaise?: number;
  enforceCreditLimit?: boolean;
  session: ClientSession;
}) {
  const customer = await CustomerModel.findOne({
    _id: params.customerId,
    organizationId: params.organizationId,
  }).session(params.session);
  if (!customer) throw AppError.notFound('Customer not found');

  const creditDelta = params.creditDeltaPaise ?? 0;
  const advanceDelta = params.advanceDeltaPaise ?? 0;

  if (params.enforceCreditLimit && creditDelta > 0) {
    if (customer.creditBalancePaise + creditDelta > customer.creditLimitPaise) {
      throw AppError.badRequest('Customer credit limit exceeded');
    }
  }

  customer.creditBalancePaise = Math.max(0, customer.creditBalancePaise + creditDelta);
  customer.advanceBalancePaise = Math.max(0, customer.advanceBalancePaise + advanceDelta);
  await customer.save({ session: params.session });

  const branchBal = await CustomerBranchBalanceModel.findOne({
    organizationId: params.organizationId,
    branchId: params.branchId,
    customerId: customer._id,
  }).session(params.session);

  if (!branchBal) {
    await CustomerBranchBalanceModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      customerId: customer._id,
      creditBalancePaise: Math.max(0, creditDelta),
      advanceBalancePaise: Math.max(0, advanceDelta),
    }], { session: params.session });
  } else {
    branchBal.creditBalancePaise = Math.max(0, branchBal.creditBalancePaise + creditDelta);
    branchBal.advanceBalancePaise = Math.max(0, branchBal.advanceBalancePaise + advanceDelta);
    await branchBal.save({ session: params.session });
  }

  return customer;
}
