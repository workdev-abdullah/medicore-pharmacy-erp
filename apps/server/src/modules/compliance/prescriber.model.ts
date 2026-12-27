import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { PrescriberVerificationStatus } from '@medicore/shared-types';

export interface IPrescriber extends Document {
  organizationId: Types.ObjectId;
  prescriberCode: string;
  fullName: string;
  registrationAuthority?: string;
  registrationNumber?: string;
  professionalAddress?: string;
  qualification?: string;
  specialty?: string;
  clinicAffiliation?: string;
  verificationStatus: PrescriberVerificationStatus;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  auditHistory: Array<{
    action: string;
    actorUserId?: Types.ObjectId;
    notes?: string;
    at: Date;
  }>;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IPrescriber>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  prescriberCode: {
    type: String,
    required: true,
    default: () => `DOC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
  },
  fullName: { type: String, required: true, trim: true },
  registrationAuthority: { type: String, trim: true, uppercase: true },
  registrationNumber: { type: String, trim: true, uppercase: true },
  professionalAddress: { type: String, trim: true },
  qualification: { type: String, trim: true },
  specialty: { type: String, trim: true },
  clinicAffiliation: { type: String, trim: true },
  verificationStatus: {
    type: String,
    enum: ['UNVERIFIED', 'VERIFIED', 'REJECTED'],
    default: 'UNVERIFIED',
    index: true,
  },
  verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  verifiedAt: Date,
  auditHistory: [{
    action: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: String,
    at: { type: Date, default: () => new Date() },
  }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, prescriberCode: 1 }, { unique: true });
// Preferred duplicate identity key: registrationAuthority + registrationNumber (NEVER name alone)
schema.index(
  { organizationId: 1, registrationAuthority: 1, registrationNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      registrationAuthority: { $type: 'string', $gt: '' },
      registrationNumber: { $type: 'string', $gt: '' },
    },
  }
);

export const PrescriberModel = mongoose.model<IPrescriber>('Prescriber', schema);
