import mongoose, { type Document, Schema, type Types } from 'mongoose';
export interface IUser extends Document {
  organizationId: Types.ObjectId; name: string; email: string; phone?: string;
  passwordHash: string; roleIds: Types.ObjectId[]; allowedBranchIds: Types.ObjectId[];
  isOrgOwner: boolean; authVersion: number; isActive: boolean;
  failedLoginAttempts: number; lockUntil?: Date; lastLoginAt?: Date;
}
const schema = new Schema<IUser>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, lowercase: true },
  phone: { type: String, trim: true },
  passwordHash: { type: String, required: true, select: false },
  roleIds: [{ type: Schema.Types.ObjectId, ref: 'Role' }],
  allowedBranchIds: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
  isOrgOwner: { type: Boolean, default: false },
  authVersion: { type: Number, default: 1 },
  isActive: { type: Boolean, default: true },
  failedLoginAttempts: { type: Number, default: 0 },
  lockUntil: { type: Date },
  lastLoginAt: { type: Date },
}, { timestamps: true });
schema.index({ organizationId: 1, email: 1 }, { unique: true });
export const UserModel = mongoose.model<IUser>('User', schema);
