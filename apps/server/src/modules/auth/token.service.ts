import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { getEnv } from '../../config/env.js';

export interface AccessTokenPayload {
  sub: string; orgId: string; authVersion: number; tokenType: 'access';
}
export function signAccessToken(payload: Omit<AccessTokenPayload, 'tokenType'>): string {
  const env = getEnv();
  return jwt.sign({ ...payload, tokenType: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  });
}
export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, getEnv().JWT_ACCESS_SECRET) as AccessTokenPayload;
  if (decoded.tokenType !== 'access' || !decoded.sub) throw new Error('Invalid token');
  return decoded;
}
export function generateOpaqueRefreshToken() { return crypto.randomBytes(48).toString('hex'); }
export function hashRefreshToken(raw: string) { return crypto.createHash('sha256').update(raw).digest('hex'); }
