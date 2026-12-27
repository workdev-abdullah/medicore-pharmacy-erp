import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { LicenseVerificationStatus, WholesaleBuyerType } from '@medicore/shared-types';

export interface IWholesaleBuyer extends Document {
  organizationId: Types.ObjectId; buyerCode: string; businessName: string; buyerType: WholesaleBuyerType;
  contactPerson: string; phoneNormalized: string; email?: string; address: string; stateCode: string; gstin?: string;
  drugLicenses: Array<{ formType: string; licenseNumber: string; validUntil: Date }>;
  licenseVerificationStatus: LicenseVerificationStatus; licenseVerifiedBy?: Types.ObjectId; licenseVerifiedAt?: Date; licenseVerificationNotes?: string;
  creditLimitPaise: number; creditBalancePaise: number; advanceBalancePaise: number; creditDays: number; defaultDiscountBps: number; isActive: boolean;
}

const buyerSchema = new Schema<IWholesaleBuyer>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  buyerCode: { type: String, required: true, default: () => `WSB-${crypto.randomBytes(4).toString('hex').toUpperCase()}` },
  businessName: { type: String, required: true, trim: true },
  buyerType: { type: String, enum: ['RETAIL_PHARMACY', 'WHOLESALE_DISTRIBUTOR', 'HOSPITAL', 'CLINIC', 'INSTITUTION'], required: true },
  contactPerson: { type: String, required: true, trim: true },
  phoneNormalized: { type: String, required: true, index: true },
  email: { type: String, trim: true },
  address: { type: String, required: true, trim: true },
  stateCode: { type: String, required: true, default: '19' },
  gstin: { type: String, trim: true, uppercase: true },
  drugLicenses: [{ formType: { type: String, required: true }, licenseNumber: { type: String, required: true, uppercase: true }, validUntil: { type: Date, required: true } }],
  licenseVerificationStatus: { type: String, enum: ['PENDING', 'VERIFIED', 'EXPIRED', 'REJECTED'], default: 'PENDING', index: true },
  licenseVerifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  licenseVerifiedAt: Date, licenseVerificationNotes: String,
  creditLimitPaise: { type: Number, default: 0, min: 0 }, creditBalancePaise: { type: Number, default: 0, min: 0 },
  advanceBalancePaise: { type: Number, default: 0, min: 0 }, creditDays: { type: Number, default: 30, min: 0 },
  defaultDiscountBps: { type: Number, default: 0, min: 0, max: 5000 }, isActive: { type: Boolean, default: true },
}, { timestamps: true });

buyerSchema.index({ organizationId: 1, buyerCode: 1 }, { unique: true });
export const WholesaleBuyerModel = mongoose.model<IWholesaleBuyer>('WholesaleBuyer', buyerSchema);

export interface IWholesaleBuyerBranchBalance extends Document {
  organizationId: Types.ObjectId; branchId: Types.ObjectId; buyerId: Types.ObjectId;
  creditBalancePaise: number; advanceBalancePaise: number;
}
const bBalSchema = new Schema<IWholesaleBuyerBranchBalance>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  buyerId: { type: Schema.Types.ObjectId, ref: 'WholesaleBuyer', required: true },
  creditBalancePaise: { type: Number, default: 0, min: 0 }, advanceBalancePaise: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
bBalSchema.index({ branchId: 1, buyerId: 1 }, { unique: true });
export const WholesaleBuyerBranchBalanceModel = mongoose.model<IWholesaleBuyerBranchBalance>('WholesaleBuyerBranchBalance', bBalSchema);

export interface IWholesalePriceList extends Document {
  organizationId: Types.ObjectId; name: string; buyerId?: Types.ObjectId;
  items: Array<{ productId: Types.ObjectId; minOrderQty: number; unitPricePaise: number; tiers: Array<{ minQty: number; unitPricePaise: number }>; }>;
  isActive: boolean;
}
const plSchema = new Schema<IWholesalePriceList>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  buyerId: { type: Schema.Types.ObjectId, ref: 'WholesaleBuyer', index: true },
  items: [{
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    minOrderQty: { type: Number, default: 1, min: 1 },
    unitPricePaise: { type: Number, required: true, min: 0 },
    tiers: [{ minQty: { type: Number, required: true, min: 1 }, unitPricePaise: { type: Number, required: true, min: 0 } }],
  }],
  isActive: { type: Boolean, default: true },
}, { timestamps: true });
export const WholesalePriceListModel = mongoose.model<IWholesalePriceList>('WholesalePriceList', plSchema);
