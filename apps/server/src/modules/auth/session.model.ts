import mongoose, { type Document, Schema, type Types } from 'mongoose';
export interface ISession extends Document {
  userId: Types.ObjectId; organizationId: Types.ObjectId; tokenHash: string;
  familyId: string; expiresAt: Date; revokedAt?: Date;
}
const schema = new Schema<ISession>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  tokenHash: { type: String, required: true, unique: true },
  familyId: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const SessionModel = mongoose.model<ISession>('Session', schema);
