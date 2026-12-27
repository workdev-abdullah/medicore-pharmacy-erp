import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { LegalScheduleFlag, MedicineClassification, RegulatoryRuleStatus } from '@medicore/shared-types';

export interface IRegulatoryRule extends Document {
  organizationId: Types.ObjectId;
  code: string; version: number; title: string; description: string;
  status: RegulatoryRuleStatus; gazetteNotificationRef: string; gazetteDate: Date;
  effectiveFrom: Date; effectiveTo?: Date;
  matchIngredients: string[]; matchRuleCodes: string[];
  minAlcoholPercentVv?: number; minPackVolumeMl?: number;
  classification: MedicineClassification; scheduleFlags: LegalScheduleFlag[];
  prescriptionRequired: boolean; retailSaleRestricted: boolean; pharmacistSupervisionRequired: boolean;
  separateH1RegisterRequired: boolean; scheduleXDuplicateRetentionRequired: boolean;
  ndpsControlled: boolean; scheduleCPurchaserAddressRequired: boolean; qrTrackAndTraceRequired: boolean;
  licenseTypesRequired: string[];
}

const schema = new Schema<IRegulatoryRule>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  code: { type: String, required: true, trim: true, uppercase: true },
  version: { type: Number, default: 1 },
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  status: { type: String, enum: ['EFFECTIVE', 'FUTURE_DATED', 'DRAFT', 'SUPERSEDED'], default: 'EFFECTIVE', index: true },
  gazetteNotificationRef: { type: String, required: true, trim: true },
  gazetteDate: { type: Date, required: true },
  effectiveFrom: { type: Date, required: true },
  effectiveTo: Date,
  matchIngredients: { type: [String], default: [] },
  matchRuleCodes: { type: [String], default: [] },
  minAlcoholPercentVv: Number, minPackVolumeMl: Number,
  classification: {
    type: String,
    enum: ['NON_PRESCRIPTION', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'NDPS_CONTROLLED', 'PROHIBITED_BANNED_WITHDRAWN', 'LICENCE_RESTRICTED', 'UNKNOWN'],
    default: 'SCHEDULE_H',
  },
  scheduleFlags: { type: [String], enum: ['OTC', 'H', 'H1', 'H2', 'X', 'NDPS', 'C', 'C1', 'K', 'BANNED', 'UNKNOWN'], default: [] },
  prescriptionRequired: { type: Boolean, default: false },
  retailSaleRestricted: { type: Boolean, default: false },
  pharmacistSupervisionRequired: { type: Boolean, default: false },
  separateH1RegisterRequired: { type: Boolean, default: false },
  scheduleXDuplicateRetentionRequired: { type: Boolean, default: false },
  ndpsControlled: { type: Boolean, default: false },
  scheduleCPurchaserAddressRequired: { type: Boolean, default: false },
  qrTrackAndTraceRequired: { type: Boolean, default: false },
  licenseTypesRequired: { type: [String], default: [] },
}, { timestamps: true });

schema.index({ organizationId: 1, code: 1, version: 1 }, { unique: true });
export const RegulatoryRuleModel = mongoose.model<IRegulatoryRule>('RegulatoryRule', schema);
