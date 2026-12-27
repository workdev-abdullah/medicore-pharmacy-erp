import mongoose, { type ClientSession, type Document, Schema, type Types } from 'mongoose';

export interface IAuditLog extends Document {
  organizationId: Types.ObjectId;
  branchId?: Types.ObjectId;
  actorUserId?: Types.ObjectId;
  action: string;
  targetType: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}

const schema = new Schema<IAuditLog>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', index: true },
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
  action: { type: String, required: true, index: true },
  targetType: { type: String, required: true },
  targetId: String,
  metadata: Schema.Types.Mixed,
  ipAddress: String,
}, { timestamps: true });

schema.index({ organizationId: 1, createdAt: -1 });
export const AuditLogModel = mongoose.model<IAuditLog>('AuditLog', schema);

export async function recordAuditLog(
  entry: {
    organizationId: string | Types.ObjectId;
    branchId?: string | Types.ObjectId;
    actorUserId?: string | Types.ObjectId;
    action: string;
    targetType: string;
    targetId?: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
  },
  session?: ClientSession
): Promise<void> {
  await AuditLogModel.create([entry], session ? { session } : {});
}
