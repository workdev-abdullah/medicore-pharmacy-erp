import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ALL_PERMISSIONS, type Permission } from '@medicore/shared-types';
import { verifyAccessToken } from '../modules/auth/token.service.js';
import { findActiveBranchForTenant } from '../modules/org/org.queries.js';
import { RoleModel } from '../modules/users/role.model.js';
import { UserModel } from '../modules/users/user.model.js';
import { AppError } from '../shared/errors/AppError.js';

export interface AuthContext {
  userId: string;
  organizationId: string;
  isOrgOwner: boolean;
  permissions: Permission[];
  allowedBranchIds: string[];
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      branchId?: string;
    }
  }
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw AppError.unauthorized('Missing Bearer token');
    let payload;
    try {
      payload = verifyAccessToken(header.slice(7).trim());
    } catch {
      throw AppError.unauthorized('Invalid or expired token');
    }

    const user = await UserModel.findById(payload.sub).lean();
    if (!user || !user.isActive || user.authVersion !== payload.authVersion) {
      throw AppError.unauthorized('Session invalidated');
    }

    if (String(user.organizationId) !== payload.orgId) {
      throw AppError.unauthorized('Organization token mismatch');
    }

    let permissions: Permission[] = user.isOrgOwner ? [...ALL_PERMISSIONS] : [];
    if (!user.isOrgOwner && user.roleIds.length > 0) {
      const roles = await RoleModel.find({
        _id: { $in: user.roleIds },
        organizationId: user.organizationId,
      }).lean();
      permissions = Array.from(new Set(roles.flatMap((r) => r.permissions as Permission[])));
    }

    req.auth = {
      userId: String(user._id),
      organizationId: String(user.organizationId),
      isOrgOwner: user.isOrgOwner,
      permissions,
      allowedBranchIds: user.allowedBranchIds.map(String),
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) return next(AppError.unauthorized());
    if (req.auth.isOrgOwner || req.auth.permissions.includes(permission)) return next();
    next(AppError.forbidden(`Missing permission: ${permission}`));
  };
}

export async function requireBranchAccess(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.auth) throw AppError.unauthorized();
    const branchId = (req.headers['x-branch-id'] as string | undefined)?.trim();
    if (!branchId) throw AppError.badRequest('X-Branch-Id header is required');
    if (!mongoose.Types.ObjectId.isValid(branchId)) {
      throw AppError.badRequest('Invalid X-Branch-Id format');
    }

    const branch = await findActiveBranchForTenant(req.auth.organizationId, branchId);
    if (!branch) {
      throw AppError.forbidden('Branch does not exist, is inactive, or belongs to another organization');
    }

    if (!req.auth.isOrgOwner && !req.auth.allowedBranchIds.includes(branchId)) {
      throw AppError.forbidden('You do not have access to this branch');
    }

    req.branchId = branchId;
    next();
  } catch (err) {
    next(err);
  }
}
