import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IPharmacist extends Document {
  organizationId: Types.ObjectId;
  fullLegalName: string;
  statePharmacyCouncil: string;
  registrationNumber: string;
  qualification: string;
  linkedUserId?: Types.ObjectId;
  assignedBranchIds: Types.ObjectId[];
  verificationStatus: 'VERIFIED' | 'PENDING' | 'SUSPENDED';
  validUntil?: Date;
  isActive: boolean;
  auditHistory: Array<{ action: string; actorUserId?: Types.ObjectId; at: Date }>;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IPharmacist>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  fullLegalName: { type: String, required: true, trim: true },
  statePharmacyCouncil: { type: String, required: true, trim: true },
  registrationNumber: { type: String, required: true, trim: true, uppercase: true },
  qualification: { type: String, required: true, trim: true },
  linkedUserId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  assignedBranchIds: [{ type: Schema.Types.ObjectId, ref: 'Branch' }],
  verificationStatus: { type: String, enum: ['VERIFIED', 'PENDING', 'SUSPENDED'], default: 'VERIFIED' },
  validUntil: Date,
  isActive: { type: Boolean, default: true },
  auditHistory: [{
    action: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: () => new Date() },
  }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, statePharmacyCouncil: 1, registrationNumber: 1 }, { unique: true });
export const PharmacistModel = mongoose.model<IPharmacist>('Pharmacist', schema);
