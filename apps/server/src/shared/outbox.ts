import mongoose, { type ClientSession, type Document, Schema, type Types } from 'mongoose';

export type OutboxStatus = 'PENDING' | 'PROCESSING' | 'PROCESSED' | 'DEAD_LETTER';

export interface IOutboxEvent extends Document {
  organizationId: Types.ObjectId;
  branchId?: Types.ObjectId;
  aggregateType: string;
  aggregateId: Types.ObjectId;
  eventType: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lockedAt?: Date;
  lockedBy?: string;
  leaseExpiresAt?: Date;
  processedAt?: Date;
  lastError?: string;
}

const schema = new Schema<IOutboxEvent>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch' },
  aggregateType: { type: String, required: true },
  aggregateId: { type: Schema.Types.ObjectId, required: true },
  eventType: { type: String, required: true, index: true },
  payload: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ['PENDING', 'PROCESSING', 'PROCESSED', 'DEAD_LETTER'], default: 'PENDING', index: true },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 5 },
  nextAttemptAt: { type: Date, default: () => new Date(), index: true },
  lockedAt: Date,
  lockedBy: String,
  leaseExpiresAt: Date,
  processedAt: Date,
  lastError: String,
}, { timestamps: true });

schema.index({ status: 1, nextAttemptAt: 1, leaseExpiresAt: 1 });
export const OutboxEventModel = mongoose.model<IOutboxEvent>('OutboxEvent', schema);

export async function enqueueOutboxEvent(
  event: {
    organizationId: string | Types.ObjectId;
    branchId?: string | Types.ObjectId;
    aggregateType: string;
    aggregateId: Types.ObjectId;
    eventType: string;
    payload: Record<string, unknown>;
    maxAttempts?: number;
  },
  session: ClientSession
): Promise<void> {
  await OutboxEventModel.create([{ ...event, status: 'PENDING', nextAttemptAt: new Date() }], { session });
}
