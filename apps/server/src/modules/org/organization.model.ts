import mongoose, { type Document, Schema } from 'mongoose';
export interface IOrganization extends Document {
  name: string; legalName: string; gstin?: string; isCompositionScheme: boolean; status: 'ACTIVE' | 'SUSPENDED';
}
const schema = new Schema<IOrganization>({
  name: { type: String, required: true, trim: true },
  legalName: { type: String, required: true, trim: true },
  gstin: { type: String, trim: true, uppercase: true },
  isCompositionScheme: { type: Boolean, default: false },
  status: { type: String, enum: ['ACTIVE', 'SUSPENDED'], default: 'ACTIVE' },
}, { timestamps: true });
schema.index({ gstin: 1 }, { unique: true, partialFilterExpression: { gstin: { $type: 'string', $gt: '' } } });
export const OrganizationModel = mongoose.model<IOrganization>('Organization', schema);
