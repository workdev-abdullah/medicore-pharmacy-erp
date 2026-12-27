import mongoose, { type ClientSession, type Document, Schema, type Types } from 'mongoose';
import type { GstRule, SupplyType, TaxTreatment } from '@medicore/shared-types';
import { GstRuleEngine } from '@medicore/shared-utils';

export interface IGstRuleDoc extends Document {
  organizationId: Types.ObjectId;
  hsnSacPrefix?: string;
  taxTreatment?: TaxTreatment;
  supplyType?: SupplyType;
  rateBps: number;
  priority: number;
  version: number;
  effectiveFrom: Date;
  effectiveTo?: Date;
  isActive: boolean;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IGstRuleDoc>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  hsnSacPrefix: { type: String, trim: true },
  taxTreatment: { type: String, enum: ['TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST'] },
  supplyType: { type: String, enum: ['B2B', 'B2C', 'EXPORT', 'SEZ', 'STOCK_TRANSFER'] },
  rateBps: { type: Number, required: true, min: 0, max: 2800 },
  priority: { type: Number, default: 10 },
  version: { type: Number, default: 1 },
  effectiveFrom: { type: Date, default: () => new Date() },
  effectiveTo: Date,
  isActive: { type: Boolean, default: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, isActive: 1, priority: -1 });
export const GstRuleModel = mongoose.model<IGstRuleDoc>('GstRule', schema);

export async function loadOrgGstEngine(
  organizationId: string | Types.ObjectId,
  atDate: Date = new Date(),
  session?: ClientSession
): Promise<GstRuleEngine> {
  const query = GstRuleModel.find({
    organizationId,
    isActive: true,
    effectiveFrom: { $lte: atDate },
    $or: [{ effectiveTo: { $exists: false } }, { effectiveTo: null }, { effectiveTo: { $gte: atDate } }],
  }).sort({ priority: -1, version: -1 });

  if (session) query.session(session);
  const docs = await query.lean();

  const rules: GstRule[] = docs.map((d) => ({
    id: String(d._id),
    version: d.version,
    hsnSacPrefix: d.hsnSacPrefix,
    taxTreatment: d.taxTreatment,
    supplyType: d.supplyType,
    rateBps: d.rateBps,
    priority: d.priority,
  }));
  return new GstRuleEngine(rules);
}
