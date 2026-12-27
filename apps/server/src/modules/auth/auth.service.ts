import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ALL_PERMISSIONS, type AuthUser, type BranchSummary, type Permission } from '@medicore/shared-types';
import { getEnv } from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { listActiveBranchesForUser } from '../org/org.queries.js';
import { RoleModel } from '../users/role.model.js';
import { UserModel, type IUser } from '../users/user.model.js';
import { SessionModel } from './session.model.js';
import { generateOpaqueRefreshToken, hashRefreshToken, signAccessToken } from './token.service.js';

const MAX_FAILED_LOGINS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export async function buildAuthContext(user: IUser): Promise<{ user: AuthUser; branches: BranchSummary[] }> {
  const permissions: Permission[] = user.isOrgOwner
    ? [...ALL_PERMISSIONS]
    : Array.from(
        new Set(
          (await RoleModel.find({ _id: { $in: user.roleIds }, organizationId: user.organizationId }).lean())
            .flatMap((r) => r.permissions as Permission[])
        )
      );

  const branchDocs = await listActiveBranchesForUser(
    String(user.organizationId),
    user.isOrgOwner,
    user.allowedBranchIds.map(String)
  );

  const branches: BranchSummary[] = branchDocs.map((b) => ({
    id: String(b._id),
    name: b.name,
    code: b.code,
    stateCode: b.stateCode,
    address: b.address,
    phone: b.phone,
    gstin: b.gstin,
    drugLicenseNos: b.drugLicenseNos,
    hasScheduleXLicense: b.hasScheduleXLicense,
    isActive: b.isActive,
  }));

  return {
    user: {
      id: String(user._id),
      organizationId: String(user.organizationId),
      name: user.name,
      email: user.email,
      phone: user.phone,
      isOrgOwner: user.isOrgOwner,
      permissions,
      allowedBranchIds: branches.map((b) => b.id),
    },
    branches,
  };
}

export async function loginWithEmail(email: string, password: string) {
  const user = await UserModel.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  if (!user || !user.isActive) throw AppError.unauthorized('Invalid email or password');

  if (user.lockUntil && user.lockUntil.getTime() > Date.now()) {
    throw AppError.forbidden('Account temporarily locked due to failed login attempts');
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    user.failedLoginAttempts += 1;
    if (user.failedLoginAttempts >= MAX_FAILED_LOGINS) {
      user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
    }
    await user.save();
    throw AppError.unauthorized('Invalid email or password');
  }

  user.failedLoginAttempts = 0;
  user.lockUntil = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  const accessToken = signAccessToken({ sub: String(user._id), orgId: String(user.organizationId), authVersion: user.authVersion });
  const rawRefresh = generateOpaqueRefreshToken();
  await SessionModel.create({
    userId: user._id, organizationId: user.organizationId,
    tokenHash: hashRefreshToken(rawRefresh), familyId: crypto.randomUUID(),
    expiresAt: new Date(Date.now() + getEnv().REFRESH_TOKEN_EXPIRES_DAYS * 86400000),
  });

  const ctx = await buildAuthContext(user);
  return { accessToken, refreshToken: rawRefresh, ...ctx };
}

export async function rotateRefreshTokenAtomic(rawRefresh: string) {
  const tokenHash = hashRefreshToken(rawRefresh);
  const now = new Date();

  const claimed = await SessionModel.findOneAndUpdate(
    { tokenHash, revokedAt: { $exists: false }, expiresAt: { $gt: now } },
    { $set: { revokedAt: now } },
    { new: false }
  );

  if (!claimed) {
    const reused = await SessionModel.findOne({ tokenHash }).lean();
    if (reused?.revokedAt) {
      await SessionModel.updateMany({ familyId: reused.familyId }, { $set: { revokedAt: now } });
      throw AppError.unauthorized('Refresh token reuse detected. Session family revoked.');
    }
    throw AppError.unauthorized('Invalid or expired refresh token');
  }

  const user = await UserModel.findById(claimed.userId);
  if (!user || !user.isActive) throw AppError.unauthorized('Account inactive');

  const newRaw = generateOpaqueRefreshToken();
  await SessionModel.create({
    userId: user._id, organizationId: user.organizationId,
    tokenHash: hashRefreshToken(newRaw), familyId: claimed.familyId,
    expiresAt: new Date(Date.now() + getEnv().REFRESH_TOKEN_EXPIRES_DAYS * 86400000),
  });

  const accessToken = signAccessToken({ sub: String(user._id), orgId: String(user.organizationId), authVersion: user.authVersion });
  const ctx = await buildAuthContext(user);
  return { accessToken, refreshToken: newRaw, ...ctx };
}
