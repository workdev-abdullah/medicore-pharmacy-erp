import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { PatientIdentitySource } from '@medicore/shared-types';

/**
 * Deliberately minimal Patient Master (Part 3 Section 6):
 * - Stable internal Patient ID (`patientCode`) — never rely on phone number alone.
 * - NO mandatory age, DOB, gender, diagnosis, medical history, or Aadhaar.
 * - Optional phone is explicitly NON-UNIQUE (multiple family members may share one phone).
 */
export interface IPatient extends Document {
  organizationId: Types.ObjectId;
  patientCode: string;
  fullName: string;
  phoneNormalized?: string;
  addressFromPrescription?: string;
  identitySource: PatientIdentitySource;
  status: 'ACTIVE' | 'MERGED';
  mergedIntoPatientId?: Types.ObjectId;
  prescriptionIds: Types.ObjectId[];
  createdBy: Types.ObjectId;
}

const schema = new Schema<IPatient>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  patientCode: {
    type: String,
    required: true,
    default: () => `PAT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
  },
  fullName: { type: String, required: true, trim: true },
  phoneNormalized: { type: String, index: true }, // Optional & NON-UNIQUE
  addressFromPrescription: { type: String, trim: true },
  identitySource: {
    type: String,
    enum: ['SELF_PURCHASE', 'PRESCRIPTION', 'STAFF_VERIFIED'],
    required: true,
  },
  status: { type: String, enum: ['ACTIVE', 'MERGED'], default: 'ACTIVE' },
  mergedIntoPatientId: { type: Schema.Types.ObjectId, ref: 'Patient' },
  prescriptionIds: [{ type: Schema.Types.ObjectId, ref: 'Prescription' }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, patientCode: 1 }, { unique: true });
schema.index({ organizationId: 1, fullName: 1 });
export const PatientModel = mongoose.model<IPatient>('Patient', schema);
