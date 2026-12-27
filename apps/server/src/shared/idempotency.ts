import crypto from 'node:crypto';
import mongoose, { type ClientSession, type Document, Schema, type Types } from 'mongoose';
import { idempotencyKeySchema } from '@medicore/shared-validation';
import { AppError } from './errors/AppError.js';
import { runInTransaction } from './transaction.js';

export interface IIdempotencyRecord extends Document {
  organizationId: Types.ObjectId;
  branchId?: Types.ObjectId;
  operation: string;
  key: string;
  requestHash: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  statusCode?: number;
  responseBody?: unknown;
  lockExpiresAt: Date;
  expiresAt: Date;
}

const schema = new Schema<IIdempotencyRecord>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch' },
  operation: { type: String, required: true },
  key: { type: String, required: true },
  requestHash: { type: String, required: true },
  status: { type: String, enum: ['IN_PROGRESS', 'COMPLETED'], default: 'IN_PROGRESS' },
  statusCode: Number,
  responseBody: Schema.Types.Mixed,
  lockExpiresAt: { type: Date, default: () => new Date(Date.now() + 60 * 1000) },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 24 * 60 * 60 * 1000) },
}, { timestamps: true });

schema.index({ organizationId: 1, branchId: 1, operation: 1, key: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const IdempotencyModel = mongoose.model<IIdempotencyRecord>('IdempotencyRecord', schema);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[k] = canonicalize((value as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return value;
}

export function hashRequestPayload(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(payload ?? {}))).digest('hex');
}

export function parseIdempotencyKey(rawKey: string | undefined, required = true): string | undefined {
  const trimmed = rawKey?.trim();
  if (!trimmed) {
    if (required) throw AppError.badRequest('Idempotency-Key header is required for this operation');
    return undefined;
  }
  const parsed = idempotencyKeySchema.safeParse(trimmed);
  if (!parsed.success) {
    throw AppError.badRequest(parsed.error.issues[0]?.message || 'Invalid Idempotency-Key format');
  }
  return parsed.data;
}

/**
 * Concurrency-safe, ACID-coupled idempotency executor:
 * 1. Atomically claims the key outside the transaction (handling E11000 races deterministically).
 * 2. On completed replay with matching hash -> returns cached response without executing work.
 * 3. On payload mismatch or active concurrent in-progress claim -> returns 409 CONFLICT.
 * 4. Runs the business workflow in a MongoDB ACID transaction and marks the key COMPLETED inside
 *    the SAME transaction so business writes and idempotency completion commit atomically.
 * 5. On failure, deletes the IN_PROGRESS claim so the caller can safely retry with the same key.
 */
export async function executeIdempotentTransaction<T>(params: {
  organizationId: string;
  branchId?: string;
  operation: string;
  key: string | undefined;
  required?: boolean;
  payload: unknown;
  statusCodeOnSuccess?: number;
  work: (session: ClientSession) => Promise<T>;
}): Promise<{ statusCode: number; body: unknown; replayed: boolean }> {
  const validatedKey = parseIdempotencyKey(params.key, params.required ?? true);
  const successStatus = params.statusCodeOnSuccess ?? 201;

  if (!validatedKey) {
    const data = await runInTransaction((session) => params.work(session));
    return { statusCode: successStatus, body: { success: true, data }, replayed: false };
  }

  const requestHash = hashRequestPayload(params.payload);
  const scope = {
    organizationId: new mongoose.Types.ObjectId(params.organizationId),
    branchId: params.branchId ? new mongoose.Types.ObjectId(params.branchId) : undefined,
    operation: params.operation,
    key: validatedKey,
  };

  let claimId: Types.ObjectId | null = null;

  try {
    const created = await IdempotencyModel.create({
      ...scope,
      requestHash,
      status: 'IN_PROGRESS',
      lockExpiresAt: new Date(Date.now() + 60_000),
    });
    claimId = created._id as Types.ObjectId;
  } catch (err: any) {
    if (err?.code !== 11000) throw err;

    const existing = await IdempotencyModel.findOne(scope).lean();
    if (!existing) {
      throw AppError.conflict('Concurrent idempotency conflict; please retry');
    }
    if (existing.requestHash !== requestHash) {
      throw AppError.conflict('Idempotency-Key was already used with a different request payload');
    }
    if (existing.status === 'COMPLETED') {
      return {
        statusCode: existing.statusCode ?? successStatus,
        body: existing.responseBody,
        replayed: true,
      };
    }

    // Check stale lock recovery
    if (existing.lockExpiresAt && existing.lockExpiresAt.getTime() <= Date.now()) {
      const reclaimed = await IdempotencyModel.findOneAndUpdate(
        { _id: existing._id, status: 'IN_PROGRESS', lockExpiresAt: { $lte: new Date() } },
        { $set: { lockExpiresAt: new Date(Date.now() + 60_000) } },
        { new: true }
      );
      if (reclaimed) {
        claimId = reclaimed._id as Types.ObjectId;
      } else {
        throw AppError.conflict('A request with this Idempotency-Key is already in progress');
      }
    } else {
      throw AppError.conflict('A request with this Idempotency-Key is already in progress');
    }
  }

  try {
    const resultBody = await runInTransaction(async (session) => {
      const data = await params.work(session);
      const body = { success: true, data };
      await IdempotencyModel.updateOne(
        { _id: claimId },
        { $set: { status: 'COMPLETED', statusCode: successStatus, responseBody: body } },
        { session }
      );
      return body;
    });
    return { statusCode: successStatus, body: resultBody, replayed: false };
  } catch (err) {
    // Release claim only if still IN_PROGRESS so caller can retry with the same key
    if (claimId) {
      await IdempotencyModel.deleteOne({ _id: claimId, status: 'IN_PROGRESS' }).catch(() => undefined);
    }
    throw err;
  }
}
