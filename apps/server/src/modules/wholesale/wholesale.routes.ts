import { Router } from 'express';
import { normalizePhoneNumber } from '@medicore/shared-utils';
import { collectCustomerPaymentSchema, createWholesaleBuyerSchema, createWholesalePriceListSchema, verifyWholesaleBuyerLicenseSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { recordAuditLog } from '../../shared/auditLog.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { SaleModel } from '../sales/sale.models.js';
import { WholesaleBuyerModel, WholesalePriceListModel } from './wholesale.models.js';
import { collectWholesaleBuyerPayment } from './wholesale.service.js';

export const wholesaleRouter = Router();

wholesaleRouter.get('/buyers', authenticate, requirePermission('sales.view'), async (req, res, next) => {
  try {
    const search = (req.query.search as string | undefined)?.trim();
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, isActive: true };
    if (search) filter.$or = [{ businessName: { $regex: search, $options: 'i' } }, { buyerCode: { $regex: search, $options: 'i' } }, { gstin: { $regex: search, $options: 'i' } }];
    res.json({ success: true, data: await WholesaleBuyerModel.find(filter).sort({ businessName: 1 }).lean() });
  } catch (err) { next(err); }
});

wholesaleRouter.post('/buyers', authenticate, requirePermission('wholesale.manage'), validateRequest({ body: createWholesaleBuyerSchema }), async (req, res, next) => {
  try {
    const buyer = await WholesaleBuyerModel.create({
      ...req.body, organizationId: req.auth!.organizationId, phoneNormalized: normalizePhoneNumber(req.body.phone),
      drugLicenses: (req.body.drugLicenses ?? []).map((l: any) => ({ ...l, validUntil: new Date(l.validUntil) })),
      licenseVerificationStatus: 'PENDING',
    });
    res.status(201).json({ success: true, data: buyer });
  } catch (err) { next(err); }
});

wholesaleRouter.post('/buyers/:buyerId/verify-license', authenticate, requirePermission('wholesale.manage'), validateRequest({ body: verifyWholesaleBuyerLicenseSchema }), async (req, res, next) => {
  try {
    const buyer = await WholesaleBuyerModel.findOne({ _id: req.params.buyerId, organizationId: req.auth!.organizationId });
    if (!buyer) throw AppError.notFound('Wholesale buyer not found');
    buyer.licenseVerificationStatus = req.body.licenseVerificationStatus;
    buyer.licenseVerifiedBy = req.auth!.userId as any;
    buyer.licenseVerifiedAt = new Date();
    buyer.licenseVerificationNotes = req.body.notes;
    await buyer.save();
    await recordAuditLog({ organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId, action: `WHOLESALE_BUYER_LICENSE_${req.body.licenseVerificationStatus}`, targetType: 'WHOLESALE_BUYER', targetId: String(buyer._id) });
    res.json({ success: true, data: buyer });
  } catch (err) { next(err); }
});

wholesaleRouter.get('/buyers/:buyerId/ledger', authenticate, requireBranchAccess, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const buyer = await WholesaleBuyerModel.findOne({ _id: req.params.buyerId, organizationId: req.auth!.organizationId }).lean();
    if (!buyer) throw AppError.notFound('Wholesale buyer not found');
    const invoices = await SaleModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId, wholesaleBuyerId: buyer._id, saleType: 'WHOLESALE' }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: { buyer, invoices } });
  } catch (err) { next(err); }
});

wholesaleRouter.post('/buyers/:buyerId/collect', authenticate, requireBranchAccess, requirePermission('finance.manage'), validateRequest({ body: collectCustomerPaymentSchema }), async (req, res, next) => {
  try {
    const out = await executeIdempotentTransaction({
      organizationId: req.auth!.organizationId, branchId: req.branchId, operation: `WHOLESALE_COLLECT:${req.params.buyerId}`,
      key: req.headers['idempotency-key'] as string | undefined, required: true, payload: req.body, statusCodeOnSuccess: 201,
      work: (session) => collectWholesaleBuyerPayment({ organizationId: req.auth!.organizationId, branchId: req.branchId!, buyerId: String(req.params.buyerId), method: req.body.method, amountPaise: req.body.amountPaise, allowAdvance: req.body.allowAdvance, userId: req.auth!.userId, session }),
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

wholesaleRouter.get('/price-lists', authenticate, requirePermission('sales.view'), async (req, res, next) => {
  try { res.json({ success: true, data: await WholesalePriceListModel.find({ organizationId: req.auth!.organizationId, isActive: true }).sort({ createdAt: -1 }).lean() }); } catch (err) { next(err); }
});

wholesaleRouter.post('/price-lists', authenticate, requirePermission('wholesale.manage'), validateRequest({ body: createWholesalePriceListSchema }), async (req, res, next) => {
  try { res.status(201).json({ success: true, data: await WholesalePriceListModel.create({ ...req.body, organizationId: req.auth!.organizationId }) }); } catch (err) { next(err); }
});
