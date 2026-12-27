import { Router } from 'express';
import { cancelSaleSchema, createSaleReturnSchema, createSaleSchema } from '@medicore/shared-validation';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { SaleModel, SaleReturnModel } from './sale.models.js';
import {
  cancelSaleTransactional,
  completeSaleHandoverTransactional,
  createSaleReturnTransactional,
  createSaleTransactional,
} from './sales.service.js';

export const salesRouter = Router();

salesRouter.get('/', authenticate, requireBranchAccess, requirePermission('sales.view'), async (req, res, next) => {
  try {
    const saleType = req.query.saleType as string | undefined;
    const filter: Record<string, unknown> = { organizationId: req.auth!.organizationId, branchId: req.branchId };
    if (saleType) filter.saleType = saleType;
    const sales = await SaleModel.find(filter).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ success: true, data: sales });
  } catch (err) { next(err); }
});

salesRouter.get('/:saleId', authenticate, requireBranchAccess, requirePermission('sales.view'), async (req, res, next) => {
  try {
    const sale = await SaleModel.findOne({
      _id: req.params.saleId,
      organizationId: req.auth!.organizationId,
      branchId: req.branchId,
    }).lean();
    if (!sale) throw AppError.notFound('Sale not found');
    res.json({ success: true, data: sale });
  } catch (err) { next(err); }
});

salesRouter.post(
  '/',
  authenticate,
  requireBranchAccess,
  requirePermission('sales.create'),
  validateRequest({ body: createSaleSchema }),
  async (req, res, next) => {
    try {
      const result = await createSaleTransactional({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        userId: req.auth!.userId,
        isOrgOwner: req.auth!.isOrgOwner,
        permissions: req.auth!.permissions,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
        body: req.body,
      });
      res.status(result.statusCode).json(result.body);
    } catch (err) { next(err); }
  }
);

salesRouter.post(
  '/:saleId/handover',
  authenticate,
  requireBranchAccess,
  requirePermission('sales.handover'),
  async (req, res, next) => {
    try {
      const result = await completeSaleHandoverTransactional({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        saleId: String(req.params.saleId),
        userId: req.auth!.userId,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
      });
      res.status(result.statusCode).json(result.body);
    } catch (err) { next(err); }
  }
);

salesRouter.post(
  '/:saleId/cancel',
  authenticate,
  requireBranchAccess,
  requirePermission('sales.cancel'),
  validateRequest({ body: cancelSaleSchema }),
  async (req, res, next) => {
    try {
      const result = await cancelSaleTransactional({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        saleId: String(req.params.saleId),
        userId: req.auth!.userId,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
        body: req.body,
      });
      res.status(result.statusCode).json(result.body);
    } catch (err) { next(err); }
  }
);

salesRouter.get(
  '/:saleId/returns',
  authenticate,
  requireBranchAccess,
  requirePermission('sales.view'),
  async (req, res, next) => {
    try {
      const returns = await SaleReturnModel.find({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId,
        saleId: req.params.saleId,
      }).sort({ createdAt: -1 }).lean();
      res.json({ success: true, data: returns });
    } catch (err) { next(err); }
  }
);

salesRouter.post(
  '/:saleId/returns',
  authenticate,
  requireBranchAccess,
  requirePermission('sales.return'),
  validateRequest({ body: createSaleReturnSchema }),
  async (req, res, next) => {
    try {
      const result = await createSaleReturnTransactional({
        organizationId: req.auth!.organizationId,
        branchId: req.branchId!,
        saleId: String(req.params.saleId),
        userId: req.auth!.userId,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
        body: req.body,
      });
      res.status(result.statusCode).json(result.body);
    } catch (err) { next(err); }
  }
);
