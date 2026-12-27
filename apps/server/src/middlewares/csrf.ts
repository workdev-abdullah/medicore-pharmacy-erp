import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getEnv } from '../config/env.js';
import { AppError } from '../shared/errors/AppError.js';

export const CSRF_COOKIE_NAME = 'medicore_csrf_token';

export function issueCsrfCookie(res: Response): string {
  const env = getEnv();
  const token = crypto.randomBytes(24).toString('hex');
  res.cookie(CSRF_COOKIE_NAME, token, {
    httpOnly: false, // Readable by SPA to echo in X-CSRF-Token header (double-submit pattern)
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: env.REFRESH_TOKEN_EXPIRES_DAYS * 86400000,
    path: '/',
  });
  return token;
}

export function clearCsrfCookie(res: Response): void {
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
}

/**
 * Enforces double-submit CSRF verification for cookie-authenticated Web requests.
 * Native Android clients authenticate via explicit X-Client-Platform: android + X-Refresh-Token header.
 */
export function verifyWebCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (req.headers['x-client-platform'] === 'android') {
    next();
    return;
  }
  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = (req.headers['x-csrf-token'] as string | undefined)?.trim();

  if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length) {
    next(AppError.forbidden('CSRF token missing or invalid'));
    return;
  }

  const valid = crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken));
  if (!valid) {
    next(AppError.forbidden('CSRF token mismatch'));
    return;
  }
  next();
}
