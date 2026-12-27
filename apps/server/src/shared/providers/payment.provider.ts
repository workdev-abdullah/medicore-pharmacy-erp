import { getEnv } from '../../config/env.js';
import { AppError } from '../errors/AppError.js';

export function getPaymentGatewayStatus() {
  const env = getEnv();
  const enabled = env.PAYMENT_GATEWAY_PROVIDER === 'external' && Boolean(env.PAYMENT_GATEWAY_KEY_ID && env.PAYMENT_GATEWAY_KEY_SECRET);
  return {
    provider: env.PAYMENT_GATEWAY_PROVIDER,
    onlinePaymentEnabled: enabled,
    message: enabled
      ? 'External payment gateway credentials configured'
      : 'Pay-at-branch / manual settlement active. Configure PAYMENT_GATEWAY_KEY_ID & SECRET for online capture.',
  };
}

export function assertOnlineGatewayConfigured(): void {
  const st = getPaymentGatewayStatus();
  if (!st.onlinePaymentEnabled) throw AppError.badRequest(st.message);
}
