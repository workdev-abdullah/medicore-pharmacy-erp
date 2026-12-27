import { Router } from 'express';
import { createBranchSchema } from '@medicore/shared-validation';
import { authenticate, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AuditLogModel, recordAuditLog } from '../../shared/auditLog.js';
import { AppError } from '../../shared/errors/AppError.js';
import { BranchModel } from './branch.model.js';
import { OrganizationModel } from './organization.model.js';

export const orgRouter = Router();

orgRouter.get('/current', authenticate, async (req, res, next) => {
  try {
    const org = await OrganizationModel.findById(req.auth!.organizationId).lean();
    if (!org) throw AppError.notFound('Organization not found');
    res.json({ success: true, data: org });
  } catch (err) { next(err); }
});

orgRouter.patch('/current', authenticate, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const allowed: Record<string, unknown> = {};
    if (typeof req.body.name === 'string') allowed.name = req.body.name.trim();
    if (typeof req.body.legalName === 'string') allowed.legalName = req.body.legalName.trim();
    if (typeof req.body.gstin === 'string') allowed.gstin = req.body.gstin.trim().toUpperCase();
    if (typeof req.body.isCompositionScheme === 'boolean') allowed.isCompositionScheme = req.body.isCompositionScheme;

    const org = await OrganizationModel.findByIdAndUpdate(req.auth!.organizationId, { $set: allowed }, { new: true }).lean();
    if (!org) throw AppError.notFound('Organization not found');
    await recordAuditLog({
      organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
      action: 'ORG_SETTINGS_UPDATED', targetType: 'ORGANIZATION', targetId: String(org._id), metadata: allowed,
    });
    res.json({ success: true, data: org });
  } catch (err) { next(err); }
});

orgRouter.get('/branches', authenticate, async (req, res, next) => {
  try {
    const filter = req.auth!.isOrgOwner
      ? { organizationId: req.auth!.organizationId }
      : { organizationId: req.auth!.organizationId, _id: { $in: req.auth!.allowedBranchIds } };
    const branches = await BranchModel.find(filter).sort({ name: 1 }).lean();
    res.json({ success: true, data: branches });
  } catch (err) { next(err); }
});

orgRouter.post('/branches', authenticate, requirePermission('settings.manage'), validateRequest({ body: createBranchSchema }), async (req, res, next) => {
  try {
    const existing = await BranchModel.findOne({ organizationId: req.auth!.organizationId, code: req.body.code });
    if (existing) throw AppError.conflict(`Branch code ${req.body.code} already exists`);
    const branch = await BranchModel.create({ ...req.body, organizationId: req.auth!.organizationId });
    await recordAuditLog({
      organizationId: req.auth!.organizationId, branchId: String(branch._id), actorUserId: req.auth!.userId,
      action: 'BRANCH_CREATED', targetType: 'BRANCH', targetId: String(branch._id),
    });
    res.status(201).json({ success: true, data: branch });
  } catch (err) { next(err); }
});

orgRouter.patch('/branches/:branchId', authenticate, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const allowed: Record<string, unknown> = {};
    for (const k of [
      'name', 'address', 'phone', 'gstin', 'stateCode', 'drugLicenseNos', 'wholesaleLicenseNos',
      'hasScheduleXLicense', 'scheduleXLicenseNo', 'hasNdpsAuthorization', 'ndpsLicenseNo', 'isActive',
    ]) {
      if (req.body[k] !== undefined) allowed[k] = req.body[k];
    }
    const branch = await BranchModel.findOneAndUpdate(
      { _id: req.params.branchId, organizationId: req.auth!.organizationId },
      { $set: allowed },
      { new: true }
    ).lean();
    if (!branch) throw AppError.notFound('Branch not found');
    await recordAuditLog({
      organizationId: req.auth!.organizationId, branchId: String(branch._id), actorUserId: req.auth!.userId,
      action: 'BRANCH_LICENCE_SETTINGS_UPDATED', targetType: 'BRANCH', targetId: String(branch._id), metadata: allowed,
    });
    res.json({ success: true, data: branch });
  } catch (err) { next(err); }
});

orgRouter.get('/audit-logs', authenticate, requirePermission('settings.manage'), async (req, res, next) => {
  try {
    const logs = await AuditLogModel.find({ organizationId: req.auth!.organizationId }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ success: true, data: logs });
  } catch (err) { next(err); }
});
