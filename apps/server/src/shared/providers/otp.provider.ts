import { getEnv } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../errors/AppError.js';

export interface OtpDispatchResult { dispatched: boolean; provider: string; devPreviewCode?: string; }

export async function dispatchCustomerOtp(phoneNormalized: string, code: string): Promise<OtpDispatchResult> {
  const env = getEnv();
  if (env.OTP_PROVIDER === 'disabled') throw AppError.badRequest('SMS OTP login is disabled. Use Name & Mobile guest checkout.');
  if (env.OTP_PROVIDER === 'external') {
    if (!env.OTP_PROVIDER_API_KEY) throw AppError.badRequest('External OTP_PROVIDER_API_KEY is not configured');
    throw AppError.badRequest('External SMS OTP gateway requires merchant DLT template & provider endpoint configuration');
  }
  logger.info({ phone: `${phoneNormalized.slice(0, 4)}****${phoneNormalized.slice(-2)}`, provider: 'console' }, 'Dev OTP generated');
  return { dispatched: true, provider: 'console', ...(env.NODE_ENV !== 'production' ? { devPreviewCode: code } : {}) };
}
