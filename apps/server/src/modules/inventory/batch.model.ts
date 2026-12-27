import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface IInventoryBatch extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  manufacturerId: string;
  manufacturerName?: string;
  batchNumber: string;
  mfgDate?: Date;
  expiryDate: Date;
  mfgLicenseNo?: string;
  gtin?: string;
  qrRawPayload?: string;
  purchasePricePaise: number;
  wacPaise: number;
  mrpPaise: number;
  retailPricePaise: number;
  wholesalePricePaise: number;
  qtyOnHand: number;
  qtyReserved: number;
  qtyQuarantined: number;
  qtyDamaged: number;
  qtyExpired: number;
}

const schema = new Schema<IInventoryBatch>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true, index: true },
  manufacturerId: { type: String, required: true, default: 'DEFAULT_MFR', trim: true },
  manufacturerName: { type: String, trim: true },
  batchNumber: { type: String, required: true, trim: true, uppercase: true },
  mfgDate: Date,
  expiryDate: { type: Date, required: true, index: true },
  mfgLicenseNo: { type: String, trim: true },
  gtin: { type: String, trim: true },
  qrRawPayload: { type: String, trim: true },
  purchasePricePaise: { type: Number, required: true, min: 0 },
  wacPaise: { type: Number, required: true, min: 0 },
  mrpPaise: { type: Number, required: true, min: 0 },
  retailPricePaise: { type: Number, required: true, min: 0 },
  wholesalePricePaise: { type: Number, required: true, min: 0 },
  qtyOnHand: { type: Number, default: 0, min: 0 },
  qtyReserved: { type: Number, default: 0, min: 0 },
  qtyQuarantined: { type: Number, default: 0, min: 0 },
  qtyDamaged: { type: Number, default: 0, min: 0 },
  qtyExpired: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

schema.index({ branchId: 1, productId: 1, manufacturerId: 1, batchNumber: 1, expiryDate: 1 }, { unique: true });
schema.index({ organizationId: 1, branchId: 1, productId: 1, expiryDate: 1 });
export const InventoryBatchModel = mongoose.model<IInventoryBatch>('InventoryBatch', schema);
