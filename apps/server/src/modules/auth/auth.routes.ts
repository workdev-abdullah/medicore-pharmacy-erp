import { Router, type Response } from 'express';
import { loginSchema } from '@medicore/shared-validation';
import { getEnv } from '../../config/env.js';
import { authenticate } from '../../middlewares/authenticate.js';
import { clearCsrfCookie, issueCsrfCookie, verifyWebCsrf } from '../../middlewares/csrf.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { UserModel } from '../users/user.model.js';
import { buildAuthContext, loginWithEmail, rotateRefreshTokenAtomic } from './auth.service.js';
import { SessionModel } from './session.model.js';
import { hashRefreshToken } from './token.service.js';

export const authRouter = Router();
const COOKIE = 'medicore_refresh_token';

function setRefreshCookie(res: Response, token: string) {
  const env = getEnv();
  res.cookie(COOKIE, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: env.REFRESH_TOKEN_EXPIRES_DAYS * 86400000,
    path: `/api/${env.API_VERSION}/auth`,
  });
}

authRouter.post('/login', validateRequest({ body: loginSchema }), async (req, res, next) => {
  try {
    const result = await loginWithEmail(req.body.email, req.body.password);
    const isAndroid = req.headers['x-client-platform'] === 'android';
    if (!isAndroid) {
      setRefreshCookie(res, result.refreshToken);
      issueCsrfCookie(res);
    }
    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        ...(isAndroid ? { refreshToken: result.refreshToken } : {}),
        user: result.user,
        branches: result.branches,
      },
    });
  } catch (err) { next(err); }
});

authRouter.post('/refresh', verifyWebCsrf, async (req, res, next) => {
  try {
    const isAndroid = req.headers['x-client-platform'] === 'android';
    const raw = isAndroid
      ? (req.headers['x-refresh-token'] as string | undefined) || req.body?.refreshToken
      : req.cookies?.[COOKIE];
    if (!raw) throw AppError.unauthorized('Refresh token missing');

    const result = await rotateRefreshTokenAtomic(raw);
    if (!isAndroid) {
      setRefreshCookie(res, result.refreshToken);
      issueCsrfCookie(res);
    }
    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        ...(isAndroid ? { refreshToken: result.refreshToken } : {}),
        user: result.user,
        branches: result.branches,
      },
    });
  } catch (err) { next(err); }
});

authRouter.post('/logout', verifyWebCsrf, async (req, res) => {
  const raw = req.cookies?.[COOKIE] || (req.headers['x-refresh-token'] as string | undefined);
  if (raw) await SessionModel.updateOne({ tokenHash: hashRefreshToken(raw) }, { $set: { revokedAt: new Date() } });
  res.clearCookie(COOKIE, { path: `/api/${getEnv().API_VERSION}/auth` });
  clearCsrfCookie(res);
  res.json({ success: true, data: { message: 'Logged out' } });
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const user = await UserModel.findById(req.auth!.userId);
    if (!user) throw AppError.unauthorized();
    res.json({ success: true, data: await buildAuthContext(user) });
  } catch (err) { next(err); }
});
