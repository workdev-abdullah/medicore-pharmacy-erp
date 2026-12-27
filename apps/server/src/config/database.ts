import mongoose from 'mongoose';
import { getEnvDiagnostics, redactMongoUri } from './env.js';
import { logger } from './logger.js';

export async function connectDatabase(uri: string) {
  mongoose.set('strictQuery', true);
  const safeUri = redactMongoUri(uri);
  const diag = getEnvDiagnostics();
  try {
    const conn = await mongoose.connect(uri, { autoIndex: process.env.NODE_ENV !== 'production', serverSelectionTimeoutMS: 10000 });
    logger.info({ host: conn.connection.host, port: conn.connection.port, dbName: conn.connection.name, uriSource: diag.mongoUriSource }, 'Connected to MongoDB');
    return conn;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleanMsg = rawMsg.replace(/(mongodb(?:\+srv)?:\/\/)([^:@\/]+):([^@\/]+)@/gi, '$1$2:[REDACTED]@');
    logger.error({ safeUri, uriSource: diag.mongoUriSource, error: cleanMsg }, 'Failed to connect to MongoDB');
    throw new Error(`MongoDB connection failed (${safeUri}, source: ${diag.mongoUriSource}): ${cleanMsg}`);
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}

export function getDatabaseStatus() {
  const { readyState, host, name, port } = mongoose.connection;
  return { connected: readyState === 1, readyState, host: host || undefined, port: port || undefined, name: name || undefined, uriSource: getEnvDiagnostics().mongoUriSource };
}
