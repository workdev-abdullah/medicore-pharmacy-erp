import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { ALL_PERMISSIONS } from '@medicore/shared-types';
import { createRoleSchema, createUserSchema } from '@medicore/shared-validation';
import { authenticate, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { recordAuditLog } from '../../shared/auditLog.js';
import { AppError } from '../../shared/errors/AppError.js';
import { RoleModel } from './role.model.js';
import { UserModel } from './user.model.js';

export const usersRouter = Router();
export const rolesRouter = Router();

rolesRouter.get('/', authenticate, requirePermission('users.manage'), async (req, res, next) => {
  try {
    const roles = await RoleModel.find({ organizationId: req.auth!.organizationId }).sort({ name: 1 }).lean();
    res.json({ success: true, data: { roles, availablePermissions: ALL_PERMISSIONS } });
  } catch (err) { next(err); }
});

rolesRouter.post('/', authenticate, requirePermission('users.manage'), validateRequest({ body: createRoleSchema }), async (req, res, next) => {
  try {
    const role = await RoleModel.create({ ...req.body, organizationId: req.auth!.organizationId });
    res.status(201).json({ success: true, data: role });
  } catch (err) { next(err); }
});

usersRouter.get('/', authenticate, requirePermission('users.manage'), async (req, res, next) => {
  try {
    const users = await UserModel.find({ organizationId: req.auth!.organizationId })
      .populate('roleIds', 'name slug permissions').sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: users });
  } catch (err) { next(err); }
});

usersRouter.post('/', authenticate, requirePermission('users.manage'), validateRequest({ body: createUserSchema }), async (req, res, next) => {
  try {
    const existing = await UserModel.findOne({ organizationId: req.auth!.organizationId, email: req.body.email });
    if (existing) throw AppError.conflict('User email already exists in this organization');
    const passwordHash = await bcrypt.hash(req.body.password, 12);
    const user = await UserModel.create({
      organizationId: req.auth!.organizationId, name: req.body.name, email: req.body.email,
      phone: req.body.phone, passwordHash, roleIds: req.body.roleIds, allowedBranchIds: req.body.allowedBranchIds,
    });
    await recordAuditLog({
      organizationId: req.auth!.organizationId, actorUserId: req.auth!.userId,
      action: 'EMPLOYEE_CREATED', targetType: 'USER', targetId: String(user._id),
    });
    res.status(201).json({ success: true, data: { id: String(user._id), name: user.name, email: user.email } });
  } catch (err) { next(err); }
});

usersRouter.patch('/:userId/status', authenticate, requirePermission('users.manage'), async (req, res, next) => {
  try {
    const user = await UserModel.findOne({ _id: req.params.userId, organizationId: req.auth!.organizationId });
    if (!user) throw AppError.notFound('User not found');
    if (user.isOrgOwner) throw AppError.badRequest('Cannot deactivate organization owner');
    user.isActive = Boolean(req.body.isActive);
    user.authVersion += 1;
    await user.save();
    res.json({ success: true, data: { id: String(user._id), isActive: user.isActive } });
  } catch (err) { next(err); }
});
