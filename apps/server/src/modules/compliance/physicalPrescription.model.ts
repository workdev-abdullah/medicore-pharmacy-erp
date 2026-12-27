import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IPhysicalPrescriptionRecord extends Document {
  organizationId: Types.ObjectId; branchId: Types.ObjectId;
  prescriptionRefNo: string; prescriptionDate: Date;
  prescriberId: Types.ObjectId;
  prescriberSnapshot: { fullName: string; registrationAuthority?: string; registrationNumber?: string; professionalAddress?: string; verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'REJECTED'; };
  patientId: Types.ObjectId;
  patientSnapshot: { patientCode: string; fullName: string; address?: string; };
  repeatDispensingAllowed: boolean; maxRepeatsAllowed: number; dispenseCount: number;
  dispensingEvents: Array<{ saleId: Types.ObjectId; invoiceNumber: string; registerSerialNumber: string; pharmacistId: Types.ObjectId; pharmacistName: string; pharmacistRegNo: string; attestation: string; dispensedAt: Date; }>;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IPhysicalPrescriptionRecord>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  prescriptionRefNo: { type: String, required: true, default: () => `PRX-${crypto.randomBytes(4).toString('hex').toUpperCase()}` },
  prescriptionDate: { type: Date, required: true },
  prescriberId: { type: Schema.Types.ObjectId, ref: 'Prescriber', required: true, index: true },
  prescriberSnapshot: {
    fullName: { type: String, required: true }, registrationAuthority: String, registrationNumber: String, professionalAddress: String,
    verificationStatus: { type: String, enum: ['VERIFIED', 'UNVERIFIED', 'REJECTED'], default: 'UNVERIFIED' },
  },
  patientId: { type: Schema.Types.ObjectId, ref: 'Patient', required: true, index: true },
  patientSnapshot: { patientCode: { type: String, required: true }, fullName: { type: String, required: true }, address: String },
  repeatDispensingAllowed: { type: Boolean, default: false },
  maxRepeatsAllowed: { type: Number, default: 0, min: 0 },
  dispenseCount: { type: Number, default: 0, min: 0 },
  dispensingEvents: [{
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
    invoiceNumber: { type: String, required: true },
    registerSerialNumber: { type: String, required: true },
    pharmacistId: { type: Schema.Types.ObjectId, ref: 'Pharmacist', required: true },
    pharmacistName: { type: String, required: true },
    pharmacistRegNo: { type: String, required: true },
    attestation: { type: String, required: true },
    dispensedAt: { type: Date, default: () => new Date() },
  }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, branchId: 1, prescriptionRefNo: 1 }, { unique: true });
export const PhysicalPrescriptionRecordModel = mongoose.model<IPhysicalPrescriptionRecord>('PhysicalPrescriptionRecord', schema);
