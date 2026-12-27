import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IBranch extends Document {
  organizationId: Types.ObjectId;
  name: string;
  code: string;
  stateCode: string;
  address?: string;
  phone?: string;
  gstin?: string;
  drugLicenseNos: string[];
  wholesaleLicenseNos: string[];
  hasScheduleXLicense: boolean;
  scheduleXLicenseNo?: string;
  hasNdpsAuthorization: boolean;
  ndpsLicenseNo?: string;
  invoicePrefix: string;
  isActive: boolean;
}

const schema = new Schema<IBranch>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  stateCode: { type: String, required: true, default: '19' },
  address: { type: String, trim: true },
  phone: { type: String, trim: true },
  gstin: { type: String, trim: true, uppercase: true },
  drugLicenseNos: { type: [String], default: [] },
  wholesaleLicenseNos: { type: [String], default: [] },
  hasScheduleXLicense: { type: Boolean, default: false },
  scheduleXLicenseNo: { type: String, trim: true },
  hasNdpsAuthorization: { type: Boolean, default: false },
  ndpsLicenseNo: { type: String, trim: true },
  invoicePrefix: { type: String, default: 'INV', uppercase: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ organizationId: 1, code: 1 }, { unique: true });
export const BranchModel = mongoose.model<IBranch>('Branch', schema);
