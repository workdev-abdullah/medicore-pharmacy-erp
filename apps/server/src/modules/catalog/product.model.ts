import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { LegalScheduleFlag, MedicineClassification, TaxTreatment } from '@medicore/shared-types';

export interface IProduct extends Document {
  organizationId: Types.ObjectId;
  name: string; genericName?: string; strengthFormulation?: string;
  sku: string; barcode?: string; hsnSacCode: string;
  manufacturerId: string; manufacturer?: string; category: string;
  classification: MedicineClassification; scheduleFlags: LegalScheduleFlag[];
  prescriptionRequired: boolean; retailSaleRestricted: boolean; pharmacistSupervisionRequired: boolean;
  separateH1RegisterRequired: boolean; scheduleXDuplicateRetentionRequired: boolean;
  ndpsControlled: boolean; scheduleCPurchaserAddressRequired: boolean; qrTrackAndTraceRequired: boolean;
  alcoholPercentVv?: number; packVolumeMl?: number;
  activeIngredients: string[]; regulatoryRuleCodes: string[]; regulatoryVerified: boolean;
  taxRateBps: number; taxTreatment: TaxTreatment;
  mrpPaise: number; defaultRetailPricePaise: number; defaultWholesalePricePaise: number;
  reorderLevel: number; isActive: boolean;
}

const schema = new Schema<IProduct>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  genericName: { type: String, trim: true },
  strengthFormulation: { type: String, trim: true },
  sku: { type: String, required: true, trim: true, uppercase: true },
  barcode: { type: String, trim: true },
  hsnSacCode: { type: String, default: '3004' },
  manufacturerId: { type: String, required: true, default: 'DEFAULT_MFR', trim: true },
  manufacturer: { type: String, trim: true },
  category: { type: String, default: 'Medicine', index: true },
  classification: {
    type: String,
    enum: ['NON_PRESCRIPTION', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'NDPS_CONTROLLED', 'PROHIBITED_BANNED_WITHDRAWN', 'LICENCE_RESTRICTED', 'UNKNOWN'],
    default: 'UNKNOWN', index: true,
  },
  scheduleFlags: { type: [String], enum: ['OTC', 'H', 'H1', 'H2', 'X', 'NDPS', 'C', 'C1', 'K', 'BANNED', 'UNKNOWN'], default: ['UNKNOWN'] },
  prescriptionRequired: { type: Boolean, default: false },
  retailSaleRestricted: { type: Boolean, default: false },
  pharmacistSupervisionRequired: { type: Boolean, default: false },
  separateH1RegisterRequired: { type: Boolean, default: false },
  scheduleXDuplicateRetentionRequired: { type: Boolean, default: false },
  ndpsControlled: { type: Boolean, default: false },
  scheduleCPurchaserAddressRequired: { type: Boolean, default: false },
  qrTrackAndTraceRequired: { type: Boolean, default: false },
  alcoholPercentVv: { type: Number, min: 0, max: 100 },
  packVolumeMl: { type: Number, min: 0 },
  activeIngredients: { type: [String], default: [] },
  regulatoryRuleCodes: { type: [String], default: [] },
  regulatoryVerified: { type: Boolean, default: false },
  taxRateBps: { type: Number, default: 1200 },
  taxTreatment: { type: String, enum: ['TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST'], default: 'TAXABLE' },
  mrpPaise: { type: Number, required: true, min: 0 },
  defaultRetailPricePaise: { type: Number, required: true, min: 0 },
  defaultWholesalePricePaise: { type: Number, required: true, min: 0 },
  reorderLevel: { type: Number, default: 10, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ organizationId: 1, sku: 1 }, { unique: true });
schema.index({ organizationId: 1, barcode: 1 }, { unique: true, partialFilterExpression: { barcode: { $type: 'string', $gt: '' } } });
export const ProductModel = mongoose.model<IProduct>('Product', schema);

export interface IManufacturer extends Document {
  organizationId: Types.ObjectId; code: string; name: string; licenseNo?: string; address?: string; isActive: boolean;
}
const mfrSchema = new Schema<IManufacturer>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  name: { type: String, required: true, trim: true },
  licenseNo: { type: String, trim: true },
  address: { type: String, trim: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
mfrSchema.index({ organizationId: 1, code: 1 }, { unique: true });
export const ManufacturerModel = mongoose.model<IManufacturer>('Manufacturer', mfrSchema);
