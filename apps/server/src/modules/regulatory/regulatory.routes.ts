import { Router } from 'express';
import { createRegulatoryRuleSchema } from '@medicore/shared-validation';
import { authenticate, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { recordAuditLog } from '../../shared/auditLog.js';
import { RegulatoryRuleModel } from './regulatoryRule.model.js';

export const regulatoryRouter = Router();

regulatoryRouter.get('/rules', authenticate, requirePermission('inventory.view'), async (req, res, next) => {
  try {
    const rules = await RegulatoryRuleModel.find({ organizationId: req.auth!.organizationId }).sort({ effectiveFrom: 1, code: 1 }).lean();
    res.json({ success: true, data: rules });
  } catch (err) { next(err); }
});

regulatoryRouter.post('/rules', authenticate, requirePermission('settings.manage'), validateRequest({ body: createRegulatoryRuleSchema }), async (req, res, next) => {
  try {
    const latest = await RegulatoryRuleModel.findOne({ organizationId: req.auth!.organizationId, code: req.body.code }).sort({ version: -1 }).lean();
    const rule = await RegulatoryRuleModel.create({
      ...req.body, organizationId: req.auth!.organizationId, version: (latest?.version ?? 0) + 1,
      gazetteDate: new Date(req.body.gazetteDate), effectiveFrom: new Date(req.body.effectiveFrom),
      effectiveTo: req.body.effectiveTo ? new Date(req.body.effectiveTo) : undefined,
    });
    await recordAuditLog({
      organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
      action: 'REGULATORY_RULE_CREATED', targetType: 'REGULATORY_RULE', targetId: String(rule._id),
      metadata: { code: rule.code, version: rule.version, gazette: rule.gazetteNotificationRef },
    });
    res.status(201).json({ success: true, data: rule });
  } catch (err) { next(err); }
});
