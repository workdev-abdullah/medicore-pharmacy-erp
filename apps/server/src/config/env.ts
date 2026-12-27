import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '../..');
const MONOREPO_ROOT = path.resolve(__dirname, '../../../..');

const isTestRuntime = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

let loadedEnvSources: string[] = [];
let mongoUriSource = 'unset';

function loadEnvironmentFiles(): void {
  loadedEnvSources = [];
  if (process.env.MONGODB_URI) {
    mongoUriSource = 'process.env (OS/shell)';
  }
  if (isTestRuntime) return;

  const candidates = [
    path.join(SERVER_ROOT, '.env.local'),
    path.join(SERVER_ROOT, '.env'),
    path.join(MONOREPO_ROOT, '.env.local'),
    path.join(MONOREPO_ROOT, '.env'),
  ];

  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const hadMongoBefore = Boolean(process.env.MONGODB_URI);
    dotenv.config({ path: filePath, override: false });
    loadedEnvSources.push(filePath);
    if (!hadMongoBefore && process.env.MONGODB_URI) {
      mongoUriSource = filePath;
    }
  }
}

loadEnvironmentFiles();

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  API_VERSION: z.string().trim().min(1).default('v1'),
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI is required (e.g. mongodb://127.0.0.1:27017/medicore?replicaSet=rs0)'),
  ALLOW_ATLAS_IN_DEV: z.string().optional().default('false'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_ACCESS_EXPIRES_IN: z.string().trim().default('15m'),
  REFRESH_TOKEN_EXPIRES_DAYS: z.coerce.number().int().min(1).default(30),
  CORS_ORIGIN: z.string().trim().default('http://localhost:5173,http://localhost:5174'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ENABLE_REGULATED_HOME_DELIVERY: z.string().optional().default('false'),
  OTP_PROVIDER: z.enum(['console', 'disabled', 'external']).default('console'),
  OTP_PROVIDER_API_KEY: z.string().optional().default(''),
  PAYMENT_GATEWAY_PROVIDER: z.enum(['manual', 'disabled', 'external']).default('manual'),
  PAYMENT_GATEWAY_KEY_ID: z.string().optional().default(''),
  PAYMENT_GATEWAY_KEY_SECRET: z.string().optional().default(''),
  EMAIL_PROVIDER: z.enum(['console', 'disabled', 'smtp']).default('console'),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function redactMongoUri(uri: string): string {
  return uri.replace(/(mongodb(?:\+srv)?:\/\/)([^:@\/]+):([^@\/]+)@/i, '$1$2:[REDACTED]@');
}

export function parseEnv(rawEnv: Record<string, string | undefined> = process.env): EnvConfig {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${result.error.issues.map((i) => ` - ${i.path.join('.')}: ${i.message}`).join('\n')}`
    );
  }
  const data = result.data;
  const isAtlasUri = /^mongodb\+srv:\/\//i.test(data.MONGODB_URI) || /mongodb\.net/i.test(data.MONGODB_URI);
  if (data.NODE_ENV === 'development' && isAtlasUri && data.ALLOW_ATLAS_IN_DEV !== 'true') {
    throw new Error(
      `Blocked unexpected MongoDB Atlas URI in development mode!\n` +
      `  Source: ${mongoUriSource}\n` +
      `  URI: ${redactMongoUri(data.MONGODB_URI)}\n` +
      `  Expected local rs0 URI: mongodb://127.0.0.1:27017/medicore?replicaSet=rs0\n` +
      `  Fix your .env or shell MONGODB_URI (or explicitly set ALLOW_ATLAS_IN_DEV=true if Atlas is intended).`
    );
  }
  return data;
}

let cachedEnv: EnvConfig | null = null;
export function getEnv(): EnvConfig {
  if (!cachedEnv) cachedEnv = parseEnv(process.env);
  return cachedEnv;
}
export function resetEnvCache(): void { cachedEnv = null; }
export function getEnvDiagnostics() { return { loadedEnvSources, mongoUriSource }; }
