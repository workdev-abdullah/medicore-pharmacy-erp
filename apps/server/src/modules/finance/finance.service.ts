import type { ClientSession, Types } from 'mongoose';
import type { PaymentDirection, PaymentEntryType, PaymentMethod } from '@medicore/shared-types';
import { AppError } from '../../shared/errors/AppError.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { adjustCustomerBalances, findCustomerForOrg } from '../customers/customer.queries.js';
import {
  adjustSupplierBalances,
  findOpenPurchasesForSupplier,
  findPurchaseByIdForSupplier,
  findSupplierForOrg,
} from '../purchases/purchase.queries.js';
import {
  findOpenSalesForCustomer,
  findSaleByIdForCustomer,
  recordRefundLiabilitySettlementOnSale,
} from '../sales/sales.queries.js';
import {
  CashRegisterModel,
  CashRegisterMovementModel,
  PaymentAllocationModel,
  PaymentModel,
  RefundLiabilityModel,
} from './finance.models.js';

export async function recordPaymentAndAllocation(params: {
  organizationId: string;
  branchId: string;
  direction: PaymentDirection;
  entryType: PaymentEntryType;
  method: PaymentMethod;
  amountPaise: number;
  targetType?: 'SALE' | 'PURCHASE' | 'CREDIT_NOTE' | 'REFUND_LIABILITY';
  targetId?: Types.ObjectId;
  allocatedPaise?: number;
  customerId?: Types.ObjectId;
  supplierId?: Types.ObjectId;
  userId: string;
  session: ClientSession;
}) {
  if (!Number.isSafeInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw AppError.badRequest('Payment amountPaise must be a positive integer');
  }
  if (params.entryType === 'REFUND' && params.direction !== 'OUT') {
    throw AppError.badRequest('Refunds must be outgoing (direction: OUT)');
  }

  // Part 7 #9: Require an OPEN cash register for CASH payment/refund/expense operations
  let openRegister = null;
  if (params.method === 'CASH') {
    openRegister = await CashRegisterModel.findOne({
      organizationId: params.organizationId,
      branchId: params.branchId,
      status: 'OPEN',
    }).session(params.session);
    if (!openRegister) {
      throw AppError.badRequest('An OPEN cash register session is required for CASH transactions on this branch');
    }
  }

  const [payment] = await PaymentModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    direction: params.direction,
    entryType: params.entryType,
    method: params.method,
    amountPaise: params.amountPaise,
    referenceType: params.targetType,
    referenceId: params.targetId,
    customerId: params.customerId,
    supplierId: params.supplierId,
    createdBy: params.userId,
  }], { session: params.session });

  if (params.targetType && params.targetId) {
    const allocAmount =
      params.allocatedPaise !== undefined
        ? params.allocatedPaise
        : params.entryType === 'REFUND' || params.entryType === 'REVERSAL'
          ? -params.amountPaise
          : params.amountPaise;

    await PaymentAllocationModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      paymentId: payment!._id,
      targetType: params.targetType,
      targetId: params.targetId,
      allocatedPaise: allocAmount,
      createdBy: params.userId,
    }], { session: params.session });
  }

  if (openRegister) {
    await CashRegisterMovementModel.create([{
      organizationId: params.organizationId,
      branchId: params.branchId,
      sessionId: openRegister._id,
      direction: params.direction,
      amountPaise: params.amountPaise,
      reason: `${params.entryType} (${params.targetType ?? 'GENERAL'})`,
      paymentId: payment!._id,
      createdBy: params.userId,
    }], { session: params.session });
  }

  return payment!;
}

/**
 * Part 7 #10: Creates an explicit RefundLiability record when a cancellation or return
 * only pays a partial refund immediately, leaving a payable balance for later settlement.
 */
export async function createRefundLiability(params: {
  organizationId: string;
  branchId: string;
  saleId: Types.ObjectId;
  saleReturnId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  amountPaise: number;
  reason: string;
  userId: string;
  session: ClientSession;
}) {
  if (params.amountPaise <= 0) return null;
  const [liability] = await RefundLiabilityModel.create([{
    organizationId: params.organizationId,
    branchId: params.branchId,
    saleId: params.saleId,
    saleReturnId: params.saleReturnId,
    customerId: params.customerId,
    originalAmountPaise: params.amountPaise,
    settledAmountPaise: 0,
    remainingAmountPaise: params.amountPaise,
    status: 'OPEN',
    reason: params.reason,
    createdBy: params.userId,
  }], { session: params.session });
  return liability!;
}

export async function settleRefundLiability(params: {
  organizationId: string;
  branchId: string;
  liabilityId: string;
  method: PaymentMethod;
  amountPaise: number;
  notes?: string;
  userId: string;
  session: ClientSession;
}) {
  const liability = await RefundLiabilityModel.findOne({
    _id: params.liabilityId,
    organizationId: params.organizationId,
    branchId: params.branchId,
    status: { $in: ['OPEN', 'PARTIALLY_SETTLED'] },
  }).session(params.session);
  if (!liability) throw AppError.notFound('Open refund liability not found');

  if (params.amountPaise > liability.remainingAmountPaise) {
    throw AppError.badRequest(
      `Settlement amount (${params.amountPaise}) exceeds remaining refund liability (${liability.remainingAmountPaise})`
    );
  }

  const payment = await recordPaymentAndAllocation({
    organizationId: params.organizationId,
    branchId: params.branchId,
    direction: 'OUT',
    entryType: 'REFUND',
    method: params.method,
    amountPaise: params.amountPaise,
    targetType: 'REFUND_LIABILITY',
    targetId: liability._id as Types.ObjectId,
    allocatedPaise: -params.amountPaise,
    customerId: liability.customerId as Types.ObjectId | undefined,
    userId: params.userId,
    session: params.session,
  });

  liability.settledAmountPaise += params.amountPaise;
  liability.remainingAmountPaise -= params.amountPaise;
  liability.status = liability.remainingAmountPaise === 0 ? 'SETTLED' : 'PARTIALLY_SETTLED';
  await liability.save({ session: params.session });

  await recordRefundLiabilitySettlementOnSale(liability.saleId as Types.ObjectId, params.amountPaise, params.session);

  await enqueueOutboxEvent({
    organizationId: params.organizationId,
    branchId: params.branchId,
    aggregateType: 'REFUND_LIABILITY',
    aggregateId: liability._id as Types.ObjectId,
    eventType: 'REFUND_LIABILITY_SETTLED',
    payload: { settledPaise: params.amountPaise, remainingPaise: liability.remainingAmountPaise, paymentId: String(payment._id) },
  }, params.session);

  return { liability, payment };
}

export async function collectCustomerOutstanding(params: {
  organizationId: string;
  branchId: string;
  customerId: string;
  method: PaymentMethod;
  amountPaise: number;
  allowAdvance: boolean;
  allocations?: Array<{ saleId: string; amountPaise: number }>;
  userId: string;
  session: ClientSession;
}) {
  const customer = await findCustomerForOrg(params.organizationId, params.customerId, params.session);
  if (!customer) throw AppError.notFound('Customer not found');

  let remainingToAllocate = params.amountPaise;
  const appliedAllocations: Array<{ saleId: Types.ObjectId; amountPaise: number }> = [];

  if (params.allocations && params.allocations.length > 0) {
    const sumRequested = params.allocations.reduce((s, a) => s + a.amountPaise, 0);
    if (sumRequested > params.amountPaise) {
      throw AppError.badRequest('Requested allocation sum exceeds payment amount');
    }

    for (const reqAlloc of params.allocations) {
      const sale = await findSaleByIdForCustomer(
        params.organizationId,
        params.branchId,
        customer._id as Types.ObjectId,
        reqAlloc.saleId,
        params.session
      );
      if (!sale) throw AppError.notFound(`Sale ${reqAlloc.saleId} not found for this customer on this branch`);
      if (reqAlloc.amountPaise > sale.dueAmountPaise) {
        throw AppError.badRequest(`Allocation (${reqAlloc.amountPaise}) exceeds due amount (${sale.dueAmountPaise}) on ${sale.invoiceNumber}`);
      }

      sale.paidAmountPaise += reqAlloc.amountPaise;
      sale.dueAmountPaise -= reqAlloc.amountPaise;
      await sale.save({ session: params.session });
      appliedAllocations.push({ saleId: sale._id as Types.ObjectId, amountPaise: reqAlloc.amountPaise });
      remainingToAllocate -= reqAlloc.amountPaise;
    }
  } else {
    const openSales = await findOpenSalesForCustomer(
      params.organizationId,
      params.branchId,
      customer._id as Types.ObjectId,
      params.session
    );

    for (const sale of openSales) {
      if (remainingToAllocate <= 0) break;
      const take = Math.min(sale.dueAmountPaise, remainingToAllocate);
      sale.paidAmountPaise += take;
      sale.dueAmountPaise -= take;
      await sale.save({ session: params.session });
      appliedAllocations.push({ saleId: sale._id as Types.ObjectId, amountPaise: take });
      remainingToAllocate -= take;
    }
  }

  if (remainingToAllocate > 0 && !params.allowAdvance) {
    throw AppError.badRequest(
      `Payment exceeds outstanding invoice balance by ${remainingToAllocate} paise. Pass allowAdvance: true to record an advance.`
    );
  }

  const settledTotal = params.amountPaise - remainingToAllocate;
  let settlementPayment = null;

  if (settledTotal > 0) {
    settlementPayment = await recordPaymentAndAllocation({
      organizationId: params.organizationId,
      branchId: params.branchId,
      direction: 'IN',
      entryType: 'PAYMENT',
      method: params.method,
      amountPaise: settledTotal,
      customerId: customer._id as Types.ObjectId,
      userId: params.userId,
      session: params.session,
    });

    for (const alloc of appliedAllocations) {
      await PaymentAllocationModel.create([{
        organizationId: params.organizationId,
        branchId: params.branchId,
        paymentId: settlementPayment._id,
        targetType: 'SALE',
        targetId: alloc.saleId,
        allocatedPaise: alloc.amountPaise,
        createdBy: params.userId,
      }], { session: params.session });
    }
  }

  let advancePayment = null;
  if (remainingToAllocate > 0 && params.allowAdvance) {
    advancePayment = await recordPaymentAndAllocation({
      organizationId: params.organizationId,
      branchId: params.branchId,
      direction: 'IN',
      entryType: 'ADVANCE',
      method: params.method,
      amountPaise: remainingToAllocate,
      customerId: customer._id as Types.ObjectId,
      userId: params.userId,
      session: params.session,
    });
  }

  const updatedCustomer = await adjustCustomerBalances({
    organizationId: params.organizationId,
    branchId: params.branchId,
    customerId: customer._id as Types.ObjectId,
    creditDeltaPaise: -settledTotal,
    advanceDeltaPaise: remainingToAllocate,
    session: params.session,
  });

  return {
    customer: {
      id: String(updatedCustomer._id),
      creditBalancePaise: updatedCustomer.creditBalancePaise,
      advanceBalancePaise: updatedCustomer.advanceBalancePaise,
    },
    settledTotalPaise: settledTotal,
    advanceRecordedPaise: remainingToAllocate,
    allocations: appliedAllocations,
    settlementPaymentId: settlementPayment?._id,
    advancePaymentId: advancePayment?._id,
  };
}

export async function paySupplierOutstanding(params: {
  organizationId: string;
  branchId: string;
  supplierId: string;
  method: PaymentMethod;
  amountPaise: number;
  allowAdvance: boolean;
  allocations?: Array<{ purchaseId: string; amountPaise: number }>;
  userId: string;
  session: ClientSession;
}) {
  const supplier = await findSupplierForOrg(params.organizationId, params.supplierId, params.session);
  if (!supplier) throw AppError.notFound('Supplier not found');

  let remainingToAllocate = params.amountPaise;
  const appliedAllocations: Array<{ purchaseId: Types.ObjectId; amountPaise: number }> = [];

  if (params.allocations && params.allocations.length > 0) {
    const sumRequested = params.allocations.reduce((s, a) => s + a.amountPaise, 0);
    if (sumRequested > params.amountPaise) {
      throw AppError.badRequest('Requested allocation sum exceeds payment amount');
    }
    for (const reqAlloc of params.allocations) {
      const purchase = await findPurchaseByIdForSupplier(
        params.organizationId,
        params.branchId,
        supplier._id as Types.ObjectId,
        reqAlloc.purchaseId,
        params.session
      );
      if (!purchase) throw AppError.notFound(`Purchase ${reqAlloc.purchaseId} not found for this supplier`);
      if (reqAlloc.amountPaise > purchase.dueAmountPaise) {
        throw AppError.badRequest(`Allocation exceeds purchase due amount (${purchase.dueAmountPaise})`);
      }
      purchase.paidAmountPaise += reqAlloc.amountPaise;
      purchase.dueAmountPaise -= reqAlloc.amountPaise;
      await purchase.save({ session: params.session });
      appliedAllocations.push({ purchaseId: purchase._id as Types.ObjectId, amountPaise: reqAlloc.amountPaise });
      remainingToAllocate -= reqAlloc.amountPaise;
    }
  } else {
    const openPurchases = await findOpenPurchasesForSupplier(
      params.organizationId,
      params.branchId,
      supplier._id as Types.ObjectId,
      params.session
    );

    for (const purchase of openPurchases) {
      if (remainingToAllocate <= 0) break;
      const take = Math.min(purchase.dueAmountPaise, remainingToAllocate);
      purchase.paidAmountPaise += take;
      purchase.dueAmountPaise -= take;
      await purchase.save({ session: params.session });
      appliedAllocations.push({ purchaseId: purchase._id as Types.ObjectId, amountPaise: take });
      remainingToAllocate -= take;
    }
  }

  if (remainingToAllocate > 0 && !params.allowAdvance) {
    throw AppError.badRequest(
      `Payment exceeds supplier outstanding balance by ${remainingToAllocate} paise. Pass allowAdvance: true to record a supplier advance.`
    );
  }

  const settledTotal = params.amountPaise - remainingToAllocate;
  if (settledTotal > 0) {
    const payment = await recordPaymentAndAllocation({
      organizationId: params.organizationId,
      branchId: params.branchId,
      direction: 'OUT',
      entryType: 'PAYMENT',
      method: params.method,
      amountPaise: settledTotal,
      supplierId: supplier._id as Types.ObjectId,
      userId: params.userId,
      session: params.session,
    });

    for (const alloc of appliedAllocations) {
      await PaymentAllocationModel.create([{
        organizationId: params.organizationId,
        branchId: params.branchId,
        paymentId: payment._id,
        targetType: 'PURCHASE',
        targetId: alloc.purchaseId,
        allocatedPaise: alloc.amountPaise,
        createdBy: params.userId,
      }], { session: params.session });
    }
  }

  if (remainingToAllocate > 0 && params.allowAdvance) {
    await recordPaymentAndAllocation({
      organizationId: params.organizationId,
      branchId: params.branchId,
      direction: 'OUT',
      entryType: 'ADVANCE',
      method: params.method,
      amountPaise: remainingToAllocate,
      supplierId: supplier._id as Types.ObjectId,
      userId: params.userId,
      session: params.session,
    });
  }

  const updatedSupplier = await adjustSupplierBalances({
    organizationId: params.organizationId,
    branchId: params.branchId,
    supplierId: supplier._id as Types.ObjectId,
    balanceDeltaPaise: -settledTotal,
    advanceDeltaPaise: remainingToAllocate,
    session: params.session,
  });

  return {
    supplier: {
      id: String(updatedSupplier._id),
      balancePaise: updatedSupplier.balancePaise,
      advanceBalancePaise: updatedSupplier.advanceBalancePaise,
    },
    settledTotalPaise: settledTotal,
    advanceRecordedPaise: remainingToAllocate,
    allocations: appliedAllocations,
  };
}
