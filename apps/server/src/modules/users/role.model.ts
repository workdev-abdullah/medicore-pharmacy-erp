import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { Permission } from '@medicore/shared-types';
export interface IRole extends Document {
  organizationId: Types.ObjectId; name: string; slug: string; permissions: Permission[]; isSystemRole: boolean;
}
const schema = new Schema<IRole>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, trim: true, lowercase: true },
  permissions: [{ type: String, required: true }],
  isSystemRole: { type: Boolean, default: false },
}, { timestamps: true });
schema.index({ organizationId: 1, slug: 1 }, { unique: true });
export const RoleModel = mongoose.model<IRole>('Role', schema);
