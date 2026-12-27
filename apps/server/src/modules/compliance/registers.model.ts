import mongoose, { type ClientSession, type Document, Schema, type Types } from 'mongoose';
import { getIndianFinancialYear } from '@medicore/shared-utils';
import { enforceAppendOnlyImmutability } from '../../shared/immutability.js';

const registerCounterSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  financialYear: { type: String, required: true },
  registerType: { type: String, enum: ['PRESCRIPTION', 'SCHEDULE_H1', 'SCHEDULE_X'], required: true },
  seq: { type: Number, default: 0 },
});
registerCounterSchema.index({ branchId: 1, financialYear: 1, registerType: 1 }, { unique: true });
export const RegisterCounterModel = mongoose.model('RegisterCounter', registerCounterSchema);

export async function allocateRegisterSerial(params: {
  organizationId: string | Types.ObjectId;
  branchId: string | Types.ObjectId;
  branchCode: string;
  registerType: 'PRESCRIPTION' | 'SCHEDULE_H1' | 'SCHEDULE_X';
  session: ClientSession;
}): Promise<string> {
  const fy = getIndianFinancialYear(new Date());
  const counter = await RegisterCounterModel.findOneAndUpdate(
    { organizationId: params.organizationId, branchId: params.branchId, financialYear: fy, registerType: params.registerType },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session: params.session }
  );
  const tag = params.registerType === 'PRESCRIPTION' ? 'RXREG' : params.registerType === 'SCHEDULE_H1' ? 'H1REG' : 'XREG';
  return `${params.branchCode.toUpperCase()}/${fy}/${tag}/${String(counter.seq).padStart(5, '0')}`;
}

export interface IPrescriptionRegisterEntry extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  serialNumber: string;
  supplyDate: Date;
  saleId: Types.ObjectId;
  invoiceNumber: string;
  prescriptionId: Types.ObjectId;
  prescriberId?: Types.ObjectId;
  prescriberName: string;
  prescriberAddress?: string;
  prescriberRegNo?: string;
  patientId?: Types.ObjectId;
  patientName: string;
  patientAddress?: string;
  items: Array<{
    productId: Types.ObjectId;
    drugName: string;
    strengthFormulation?: string;
    quantitySupplied: number;
    manufacturer: string;
    batchNumber: string;
    expiryDate: Date;
  }>;
  pharmacistId: Types.ObjectId;
  pharmacistName: string;
  pharmacistRegNo: string;
  pharmacistCouncil: string;
  pharmacistAttestation: string;
  retainUntil: Date;
}

const rxRegSchema = new Schema<IPrescriptionRegisterEntry>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  serialNumber: { type: String, required: true },
  supplyDate: { type: Date, required: true, index: true },
  saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
  invoiceNumber: { type: String, required: true },
  prescriptionId: { type: Schema.Types.ObjectId, ref: 'Prescription', required: true, index: true },
  prescriberId: { type: Schema.Types.ObjectId, ref: 'Prescriber', index: true },
  prescriberName: { type: String, required: true },
  prescriberAddress: String,
  prescriberRegNo: String,
  patientId: { type: Schema.Types.ObjectId, ref: 'Patient', index: true },
  patientName: { type: String, required: true },
  patientAddress: String,
  items: [{
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    drugName: { type: String, required: true },
    strengthFormulation: String,
    quantitySupplied: { type: Number, required: true, min: 1 },
    manufacturer: { type: String, required: true },
    batchNumber: { type: String, required: true },
    expiryDate: { type: Date, required: true },
  }],
  pharmacistId: { type: Schema.Types.ObjectId, ref: 'Pharmacist', required: true },
  pharmacistName: { type: String, required: true },
  pharmacistRegNo: { type: String, required: true },
  pharmacistCouncil: { type: String, required: true },
  pharmacistAttestation: { type: String, required: true },
  retainUntil: { type: Date, required: true },
}, { timestamps: true });

rxRegSchema.index({ branchId: 1, serialNumber: 1 }, { unique: true });
enforceAppendOnlyImmutability(rxRegSchema, 'PrescriptionRegister');
export const PrescriptionRegisterModel = mongoose.model<IPrescriptionRegisterEntry>('PrescriptionRegister', rxRegSchema);

/**
 * Separate Schedule H1 Register (Drugs Rules, 1945 Rule 65 — mandatory 3-year retention).
 */
export interface IScheduleH1RegisterEntry extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  serialNumber: string;
  supplyDate: Date;
  saleId: Types.ObjectId;
  invoiceNumber: string;
  prescriptionId: Types.ObjectId;
  prescriberName: string;
  prescriberAddress: string;
  patientName: string;
  drugName: string;
  quantitySupplied: number;
  batchNumber: string;
  expiryDate: Date;
  pharmacistId: Types.ObjectId;
  retainUntil: Date;
}

const h1Schema = new Schema<IScheduleH1RegisterEntry>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  serialNumber: { type: String, required: true },
  supplyDate: { type: Date, required: true, index: true },
  saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
  invoiceNumber: { type: String, required: true },
  prescriptionId: { type: Schema.Types.ObjectId, ref: 'Prescription', required: true },
  prescriberName: { type: String, required: true },
  prescriberAddress: { type: String, required: true },
  patientName: { type: String, required: true },
  drugName: { type: String, required: true },
  quantitySupplied: { type: Number, required: true, min: 1 },
  batchNumber: { type: String, required: true },
  expiryDate: { type: Date, required: true },
  pharmacistId: { type: Schema.Types.ObjectId, ref: 'Pharmacist', required: true },
  retainUntil: { type: Date, required: true }, // +3 years
}, { timestamps: true });

h1Schema.index({ branchId: 1, serialNumber: 1 }, { unique: true });
enforceAppendOnlyImmutability(h1Schema, 'ScheduleH1Register');
export const ScheduleH1RegisterModel = mongoose.model<IScheduleH1RegisterEntry>('ScheduleH1Register', h1Schema);

/**
 * Schedule X Register (Drugs Rules, 1945 — duplicate prescription copy retained for 2 years).
 */
export interface IScheduleXRegisterEntry extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  serialNumber: string;
  supplyDate: Date;
  saleId: Types.ObjectId;
  invoiceNumber: string;
  prescriptionId: Types.ObjectId;
  duplicateCopyRetained: boolean;
  prescriberName: string;
  prescriberAddress: string;
  patientName: string;
  patientAddress?: string;
  drugName: string;
  quantitySupplied: number;
  batchNumber: string;
  expiryDate: Date;
  pharmacistId: Types.ObjectId;
  retainUntil: Date;
}

const xSchema = new Schema<IScheduleXRegisterEntry>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  serialNumber: { type: String, required: true },
  supplyDate: { type: Date, required: true, index: true },
  saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true },
  invoiceNumber: { type: String, required: true },
  prescriptionId: { type: Schema.Types.ObjectId, ref: 'Prescription', required: true },
  duplicateCopyRetained: { type: Boolean, required: true },
  prescriberName: { type: String, required: true },
  prescriberAddress: { type: String, required: true },
  patientName: { type: String, required: true },
  patientAddress: String,
  drugName: { type: String, required: true },
  quantitySupplied: { type: Number, required: true, min: 1 },
  batchNumber: { type: String, required: true },
  expiryDate: { type: Date, required: true },
  pharmacistId: { type: Schema.Types.ObjectId, ref: 'Pharmacist', required: true },
  retainUntil: { type: Date, required: true }, // +2 years
}, { timestamps: true });

xSchema.index({ branchId: 1, serialNumber: 1 }, { unique: true });
enforceAppendOnlyImmutability(xSchema, 'ScheduleXRegister');
export const ScheduleXRegisterModel = mongoose.model<IScheduleXRegisterEntry>('ScheduleXRegister', xSchema);
