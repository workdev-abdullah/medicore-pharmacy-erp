import { Router } from 'express';
import {
  closeRegisterSchema,
  collectCustomerPaymentSchema,
  createExpenseSchema,
  openRegisterSchema,
  registerAdjustmentSchema,
  paySupplierSchema,
  settleRefundLiabilitySchema,
} from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { runInTransaction } from '../../shared/transaction.js';
import { listCompletedSalesAndReturnsForPnl } from '../sales/sales.queries.js';
import { CashRegisterAdjustmentModel, CashRegisterModel, CashRegisterMovementModel, ExpenseModel, PaymentModel, RefundLiabilityModel } from './finance.models.js';
import {
  collectCustomerOutstanding,
  paySupplierOutstanding,
  recordPaymentAndAllocation,
  settleRefundLiability,
} from './finance.service.js';

export const financeRouter = Router();

financeRouter.get('/payments', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const payments = await PaymentModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId })
      .sort({ createdAt: -1 }).limit(50).lean();
    res.json({ success: true, data: payments });
  } catch (err) { next(err); }
});

financeRouter.get('/refund-liabilities', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const list = await RefundLiabilityModel.find({
      organizationId: req.auth!.organizationId,
      branchId: req.branchId,
    }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: list });
  } catch (err) { next(err); }
});

financeRouter.post(
  '/refund-liabilities/:liabilityId/settle',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: settleRefundLiabilitySchema }),
  async (req, res, next) => {
    try {
      const out = await executeIdempotentTransaction({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        operation: `REFUND_LIABILITY_SETTLE:${req.params.liabilityId}`,
        key: req.headers['idempotency-key'] as string | undefined,
        required: true,
        payload: req.body,
        statusCodeOnSuccess: 200,
        work: (session) =>
          settleRefundLiability({
            organizationId: req.auth!.organizationId,
            branchId: req.branchId!,
            liabilityId: String(req.params.liabilityId),
            ...req.body,
            userId: req.auth!.userId,
            session,
          }),
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) { next(err); }
  }
);

financeRouter.post(
  '/customers/:customerId/collect',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: collectCustomerPaymentSchema }),
  async (req, res, next) => {
    try {
      const out = await executeIdempotentTransaction({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        operation: `CUSTOMER_COLLECT:${req.params.customerId}`,
        key: req.headers['idempotency-key'] as string | undefined,
        required: true,
        payload: req.body,
        statusCodeOnSuccess: 201,
        work: (session) =>
          collectCustomerOutstanding({
            organizationId: req.auth!.organizationId,
            branchId: req.branchId!,
            customerId: String(req.params.customerId),
            ...req.body,
            userId: req.auth!.userId,
            session,
          }),
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) { next(err); }
  }
);

financeRouter.post(
  '/suppliers/:supplierId/pay',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: paySupplierSchema }),
  async (req, res, next) => {
    try {
      const out = await executeIdempotentTransaction({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        operation: `SUPPLIER_PAY:${req.params.supplierId}`,
        key: req.headers['idempotency-key'] as string | undefined,
        required: true,
        payload: req.body,
        statusCodeOnSuccess: 201,
        work: (session) =>
          paySupplierOutstanding({
            organizationId: req.auth!.organizationId,
            branchId: req.branchId!,
            supplierId: String(req.params.supplierId),
            ...req.body,
            userId: req.auth!.userId,
            session,
          }),
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) { next(err); }
  }
);

financeRouter.get('/register/current', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const session = await CashRegisterModel.findOne({
      organizationId: req.auth!.organizationId,
      branchId: req.branchId,
      status: 'OPEN',
    }).lean();
    res.json({ success: true, data: session });
  } catch (err) { next(err); }
});

financeRouter.post(
  '/register/open',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: openRegisterSchema }),
  async (req, res, next) => {
    try {
      const existing = await CashRegisterModel.findOne({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        registerId: req.body.registerId,
        status: 'OPEN',
      });
      if (existing) throw AppError.conflict('Cash register is already open');
      const session = await CashRegisterModel.create({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        registerId: req.body.registerId,
        openedBy: req.auth!.userId,
        openingCashPaise: req.body.openingCashPaise,
      });
      res.status(201).json({ success: true, data: session });
    } catch (err) { next(err); }
  }
);

financeRouter.post(
  '/register/close',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: closeRegisterSchema }),
  async (req, res, next) => {
    try {
      const closed = await runInTransaction(async (dbSession) => {
        const reg = await CashRegisterModel.findOne({
          organizationId: req.auth!.organizationId,
          branchId: req.branchId,
          registerId: req.body.registerId,
          status: 'OPEN',
        }).session(dbSession);
        if (!reg) throw AppError.notFound('No open cash register found');

        const movements = await CashRegisterMovementModel.find({ sessionId: reg._id }).session(dbSession).lean();
        const netFlow = movements.reduce((s, m) => s + (m.direction === 'IN' ? m.amountPaise : -m.amountPaise), 0);
        const expectedCashPaise = reg.openingCashPaise + netFlow;
        const variancePaise = req.body.closingCashPaise - expectedCashPaise;

        if (variancePaise !== 0 && !req.body.varianceReason) {
          throw AppError.badRequest('varianceReason is required when closing cash differs from expected cash');
        }

        reg.expectedCashPaise = expectedCashPaise;
        reg.closingCashPaise = req.body.closingCashPaise;
        reg.variancePaise = variancePaise;
        reg.varianceReason = req.body.varianceReason;
        reg.notes = req.body.notes;
        reg.closedBy = req.auth!.userId as any;
        reg.closedAt = new Date();
        reg.status = 'CLOSED';
        await reg.save({ session: dbSession });
        return reg;
      });
      res.json({ success: true, data: closed });
    } catch (err) { next(err); }
  }
);

financeRouter.get('/expenses', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const expenses = await ExpenseModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId })
      .sort({ expenseDate: -1 }).limit(50).lean();
    res.json({ success: true, data: expenses });
  } catch (err) { next(err); }
});

financeRouter.post(
  '/expenses',
  authenticate,
  requireBranchAccess,
  requirePermission('finance.manage'),
  validateRequest({ body: createExpenseSchema }),
  async (req, res, next) => {
    try {
      const out = await executeIdempotentTransaction({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        operation: 'EXPENSE_CREATE',
        key: req.headers['idempotency-key'] as string | undefined,
        required: true,
        payload: req.body,
        statusCodeOnSuccess: 201,
        work: async (session) => {
          const [created] = await ExpenseModel.create([{
            ...req.body,
            organizationId: req.auth!.organizationId,
            branchId: req.branchId,
            createdBy: req.auth!.userId,
          }], { session });

          await recordPaymentAndAllocation({
            organizationId: req.auth!.organizationId,
            branchId: req.branchId!,
            direction: 'OUT',
            entryType: 'PAYMENT',
            method: req.body.paymentMethod,
            amountPaise: req.body.amountPaise,
            userId: req.auth!.userId,
            session,
          });
          return created!;
        },
      });
      res.status(out.statusCode).json(out.body);
    } catch (err) { next(err); }
  }
);

financeRouter.get('/pnl', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const scope = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    const [{ sales, returns }, expenses, payments] = await Promise.all([
      listCompletedSalesAndReturnsForPnl(req.auth!.organizationId, req.branchId!),
      ExpenseModel.find(scope).lean(),
      PaymentModel.find({ ...scope, direction: 'IN', entryType: { $ne: 'REFUND' } }).lean(),
    ]);

    const returnTaxable = returns.reduce((s, r) => s + r.items.reduce((is, i) => is + i.reversedTaxSnapshot.taxableValuePaise, 0), 0);
    const returnTax = returns.reduce((s, r) => s + r.items.reduce((is, i) => is + i.reversedTaxSnapshot.totalTaxPaise, 0), 0);
    const returnGross = returns.reduce((s, r) => s + r.totalReturnPaise, 0);

    const revenuePaise = sales.reduce((s, sale) => s + sale.subtotalPaise, 0) + returnTaxable;
    const totalTaxCollectedPaise = sales.reduce((s, sale) => s + sale.totalTaxPaise, 0) + returnTax;
    const grossSalesPaise = sales.reduce((s, sale) => s + sale.grandTotalPaise, 0) - returnGross;
    const cogsPaise = sales.reduce(
      (s, sale) => s + sale.items.reduce((is, i) => is + i.wacAtSalePaise * i.quantity, 0),
      0
    );
    const totalExpensesPaise = expenses.reduce((s, e) => s + e.amountPaise, 0);
    const grossProfitPaise = revenuePaise - cogsPaise;
    const netProfitPaise = grossProfitPaise - totalExpensesPaise;

    const collectionsByMethod: Record<string, number> = {};
    for (const p of payments) {
      collectionsByMethod[p.method] = (collectionsByMethod[p.method] ?? 0) + p.amountPaise;
    }

    res.json({
      success: true,
      data: {
        basis: 'OPERATIONAL_ESTIMATE',
        salesCount: sales.length,
        returnsCount: returns.length,
        revenuePaise,
        totalTaxCollectedPaise,
        grossSalesPaise,
        cogsPaise,
        grossProfitPaise,
        totalExpensesPaise,
        netProfitPaise,
        collectionsByMethod,
      },
    });
  } catch (err) { next(err); }
});

financeRouter.get('/register/history', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await CashRegisterModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId }).sort({ openedAt: -1 }).limit(30).lean() }); } catch (err) { next(err); }
});
financeRouter.post('/register/adjustments', authenticate, requireBranchAccess, requirePermission('finance.manage'), validateRequest({ body: registerAdjustmentSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: `REGISTER_ADJ:${req.body.sessionId}`,
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: async (session) => {
        const closedReg = await CashRegisterModel.findOne({ _id: req.body.sessionId, organizationId: req.auth!.organizationId, branchId: req.branchId, status: 'CLOSED' }).session(session).lean();
        if (!closedReg) throw AppError.notFound('Closed cash register session not found');
        const [adj] = await CashRegisterAdjustmentModel.create([{ organizationId: req.auth!.organizationId, branchId: req.branchId, sessionId: closedReg._id, direction: req.body.direction, amountPaise: req.body.amountPaise, reason: req.body.reason, createdBy: req.auth!.userId }], { session });
        await enqueueOutboxEvent({ organizationId: req.auth!.organizationId, branchId: req.branchId, aggregateType: 'CASH_REGISTER_ADJUSTMENT', aggregateId: adj!._id as any, eventType: 'REGISTER_ADJUSTED', payload: { sessionId: String(closedReg._id), direction: req.body.direction, amountPaise: req.body.amountPaise } }, session);
        return adj!;
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});
