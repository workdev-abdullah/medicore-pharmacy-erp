import mongoose, { type Document, Schema, type Types } from 'mongoose';

export interface ISupplier extends Document {
  organizationId: Types.ObjectId;
  name: string; phone: string; email?: string; gstin?: string;
  stateCode: string; address?: string; creditDays: number;
  balancePaise: number; advanceBalancePaise: number; isActive: boolean;
}

const supplierSchema = new Schema<ISupplier>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  email: { type: String, trim: true },
  gstin: { type: String, trim: true, uppercase: true },
  stateCode: { type: String, default: '19' },
  address: { type: String, trim: true },
  creditDays: { type: Number, default: 30 },
  balancePaise: { type: Number, default: 0, min: 0 },
  advanceBalancePaise: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

export const SupplierModel = mongoose.model<ISupplier>('Supplier', supplierSchema);

export interface IPurchase extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  supplierId: Types.ObjectId;
  supplierInvoiceNo: string;
  invoiceDate: Date;
  items: Array<{
    productId: Types.ObjectId; productName: string; batchNumber: string;
    expiryDate: Date; quantity: number; unitCostPaise: number; lineTotalPaise: number;
  }>;
  totalAmountPaise: number;
  paidAmountPaise: number;
  dueAmountPaise: number;
  createdBy: Types.ObjectId;
}

const purchaseSchema = new Schema<IPurchase>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
  supplierInvoiceNo: { type: String, required: true, trim: true },
  invoiceDate: { type: Date, default: Date.now },
  items: [{
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    batchNumber: { type: String, required: true },
    expiryDate: { type: Date, required: true },
    quantity: { type: Number, required: true },
    unitCostPaise: { type: Number, required: true },
    lineTotalPaise: { type: Number, required: true },
  }],
  totalAmountPaise: { type: Number, required: true, min: 0 },
  paidAmountPaise: { type: Number, default: 0, min: 0 },
  dueAmountPaise: { type: Number, default: 0, min: 0 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

purchaseSchema.index({ branchId: 1, supplierId: 1, supplierInvoiceNo: 1 }, { unique: true });
export const PurchaseModel = mongoose.model<IPurchase>('Purchase', purchaseSchema);

export interface ISupplierBranchBalance extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  supplierId: Types.ObjectId;
  balancePaise: number;
  advanceBalancePaise: number;
}

const supplierBranchBalSchema = new Schema<ISupplierBranchBalance>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
  balancePaise: { type: Number, default: 0, min: 0 },
  advanceBalancePaise: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

supplierBranchBalSchema.index({ branchId: 1, supplierId: 1 }, { unique: true });
export const SupplierBranchBalanceModel = mongoose.model<ISupplierBranchBalance>('SupplierBranchBalance', supplierBranchBalSchema);

export interface IPurchaseReturn extends Document {
  organizationId: Types.ObjectId; branchId: Types.ObjectId; purchaseId: Types.ObjectId; supplierId: Types.ObjectId;
  debitNoteNumber: string;
  items: Array<{ productId: Types.ObjectId; productName: string; batchNumber: string; quantity: number; unitCostPaise: number; returnAmountPaise: number; }>;
  totalReturnPaise: number; reason: string; createdBy: Types.ObjectId;
}
const prSchema = new Schema<IPurchaseReturn>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  purchaseId: { type: Schema.Types.ObjectId, ref: 'Purchase', required: true, index: true },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
  debitNoteNumber: { type: String, required: true },
  items: [{ productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true }, productName: { type: String, required: true }, batchNumber: { type: String, required: true }, quantity: { type: Number, required: true, min: 1 }, unitCostPaise: { type: Number, required: true, min: 0 }, returnAmountPaise: { type: Number, required: true, min: 0 } }],
  totalReturnPaise: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
prSchema.index({ branchId: 1, debitNoteNumber: 1 }, { unique: true });
export const PurchaseReturnModel = mongoose.model<IPurchaseReturn>('PurchaseReturn', prSchema);
