import { Router } from 'express';
import { normalizePhoneNumber } from '@medicore/shared-utils';
import { createCustomerSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { CustomerBranchBalanceModel, CustomerModel } from './customer.model.js';

export const customersRouter = Router();

customersRouter.get('/', authenticate, requirePermission('sales.view'), async (req, res, next) => {
  try {
    const type = req.query.type as string | undefined;
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, isActive: true };
    if (type) filter.type = type;
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { phoneNormalized: { $regex: search.replace(/\s+/g, ''), $options: 'i' } },
        { customerCode: { $regex: search, $options: 'i' } },
      ];
    }
    const customers = await CustomerModel.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: customers });
  } catch (err) { next(err); }
});

customersRouter.get('/branch-balances', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const balances = await CustomerBranchBalanceModel.find({
      organizationId: req.auth!.organizationId,
      branchId: req.branchId,
    }).populate('customerId', 'name customerCode phoneNormalized type').lean();
    res.json({ success: true, data: balances });
  } catch (err) { next(err); }
});

customersRouter.post('/', authenticate, requirePermission('sales.create'), validateRequest({ body: createCustomerSchema }), async (req, res, next) => {
  try {
    const phoneNormalized = req.body.phone ? normalizePhoneNumber(req.body.phone) : undefined;
    const customer = await CustomerModel.create({
      ...req.body,
      organizationId: req.auth!.organizationId,
      ...(phoneNormalized ? { phoneNormalized } : {}),
    });
    res.status(201).json({ success: true, data: customer });
  } catch (err) { next(err); }
});
