import rateLimit from 'express-rate-limit';
export function createApiRateLimiter() {
  return rateLimit({ windowMs: 15 * 60 * 1000, max: 500, standardHeaders: true, legacyHeaders: false });
}
export const apiRateLimiter = createApiRateLimiter();
