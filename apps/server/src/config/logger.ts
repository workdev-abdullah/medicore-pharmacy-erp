import pino from 'pino';
import { getEnv } from './env.js';

const isTestRuntime = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

function resolveLoggerOptions() {
  const level = isTestRuntime ? 'silent' : getEnv().LOG_LEVEL;
  const usePrettyTransport = !isTestRuntime && getEnv().NODE_ENV === 'development';
  return {
    level,
    base: { service: 'medicore-server' },
    redact: {
      paths: [
        'req.headers.authorization', 'req.headers.cookie', 'req.headers["x-refresh-token"]',
        '*.password', '*.passwordHash', '*.refreshToken', '*.accessToken', '*.token', '*.jwt', '*.otp', '*.apiKey', '*.secret',
      ],
      censor: '[REDACTED]',
    },
    ...(usePrettyTransport
      ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } } }
      : {}),
  };
}

export const logger = pino(resolveLoggerOptions());
