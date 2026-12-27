import { Router } from 'express';
import { createGstRuleSchema } from '@medicore/shared-validation';
import { authenticate, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { GstRuleModel } from './gstRule.model.js';

export const gstRouter = Router();

gstRouter.get('/rules', authenticate, requirePermission('finance.view'), async (req, res, next) => {
  try {
    const rules = await GstRuleModel.find({ organizationId: req.auth!.organizationId })
      .sort({ priority: -1, version: -1 })
      .lean();
    res.json({ success: true, data: rules });
  } catch (err) { next(err); }
});

gstRouter.post(
  '/rules',
  authenticate,
  requirePermission('settings.manage'),
  validateRequest({ body: createGstRuleSchema }),
  async (req, res, next) => {
    try {
      const latest = await GstRuleModel.findOne({
        organizationId: req.auth!.organizationId,
        hsnSacPrefix: req.body.hsnSacPrefix,
        taxTreatment: req.body.taxTreatment,
        supplyType: req.body.supplyType,
      }).sort({ version: -1 }).lean();

      const rule = await GstRuleModel.create({
        ...req.body,
        organizationId: req.auth!.organizationId,
        version: (latest?.version ?? 0) + 1,
        effectiveFrom: req.body.effectiveFrom ? new Date(req.body.effectiveFrom) : new Date(),
        effectiveTo: req.body.effectiveTo ? new Date(req.body.effectiveTo) : undefined,
        createdBy: req.auth!.userId,
      });
      res.status(201).json({ success: true, data: rule });
    } catch (err) { next(err); }
  }
);
