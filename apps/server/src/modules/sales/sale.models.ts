import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type {
  AccountingStatus,
  GstTaxSnapshot,
  HandoverStatus,
  PaymentMethod,
  PurchaseBasis,
  SaleType,
  WholesaleBuyerType,
} from '@medicore/shared-types';

export interface ISale extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  invoiceNumber: string;
  documentTitle: 'TAX INVOICE' | 'BILL OF SUPPLY' | 'CASH MEMO';
  saleType: SaleType;
  purchaseBasis: PurchaseBasis;
  handoverStatus: HandoverStatus;
  handedOverAt?: Date;
  handedOverBy?: Types.ObjectId;
  pharmacySnapshot: {
    legalName: string;
    branchName: string;
    branchCode: string;
    address?: string;
    phone?: string;
    gstin?: string;
    stateCode: string;
    drugLicenseNos: string[];
    wholesaleLicenseNos: string[];
    isCompositionScheme: boolean;
  };
  customerId?: Types.ObjectId;
  customerSnapshot: {
    customerCode?: string;
    name: string;
    phone?: string;
    gstin?: string;
    stateCode: string;
    statutoryAddress?: string;
  };
  prescriptionSnapshot?: {
    prescriptionId: Types.ObjectId;
    prescriptionCode: string;
    patientId?: Types.ObjectId;
    patientName: string;
    prescriberId?: Types.ObjectId;
    prescriberName: string;
    prescriberRegNo?: string;
    prescriberVerificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN';
    pharmacistId: Types.ObjectId;
    pharmacistName: string;
    pharmacistRegNo: string;
    prescriptionRegisterSerialNo: string;
    h1RegisterSerialNos: string[];
    xRegisterSerialNos: string[];
  };
  wholesaleBuyerId?: Types.ObjectId;
  wholesaleSnapshot?: {
    buyerCode: string;
    businessName: string;
    buyerType: WholesaleBuyerType;
    address: string;
    gstin?: string;
    stateCode: string;
    drugLicenses: Array<{ formType: string; licenseNumber: string; validUntil: Date }>;
    signedOrderRef?: string;
    competentPersonName?: string;
  };
  items: Array<{
    _id?: Types.ObjectId;
    productId: Types.ObjectId;
    productName: string;
    strengthFormulation?: string;
    manufacturer: string;
    batchId: Types.ObjectId;
    batchNumber: string;
    expiryDate: Date;
    quantity: number;
    mrpPaise: number;
    originalUnitPricePaise: number;
    unitPricePaise: number;
    priceOverrideReason?: string;
    priceOverrideBy?: Types.ObjectId;
    discountPaise: number;
    wacAtSalePaise: number;
    taxSnapshot: GstTaxSnapshot;
  }>;
  cartDiscountPaise: number;
  subtotalPaise: number;
  totalTaxPaise: number;
  roundingPaise: number;
  grandTotalPaise: number;
  paymentTenders: Array<{ method: PaymentMethod; amountPaise: number }>;
  paidAmountPaise: number;
  changeReturnedPaise: number;
  dueAmountPaise: number;
  refundedAmountPaise: number;
  refundLiabilityPaise: number;
  status: 'COMPLETED' | 'CANCELLED';
  cancelledAt?: Date;
  cancellationReason?: string;
  cancellationCreditNoteNumber?: string;
  accountingStatus: AccountingStatus;
  createdBy: Types.ObjectId;
}

const prescriptionSnapshotSchema = new Schema(
  {
    prescriptionId: { type: Schema.Types.ObjectId, ref: 'PhysicalPrescriptionRecord' },
    prescriptionCode: String,
    patientId: { type: Schema.Types.ObjectId, ref: 'Patient' },
    patientName: String,
    prescriberId: { type: Schema.Types.ObjectId, ref: 'Prescriber' },
    prescriberName: String,
    prescriberRegNo: String,
    prescriberVerificationStatus: { type: String, enum: ['VERIFIED', 'UNVERIFIED', 'UNKNOWN'] },
    pharmacistId: { type: Schema.Types.ObjectId, ref: 'Pharmacist' },
    pharmacistName: String,
    pharmacistRegNo: String,
    prescriptionRegisterSerialNo: String,
    h1RegisterSerialNos: { type: [String], default: [] },
    xRegisterSerialNos: { type: [String], default: [] },
  },
  { _id: false }
);

const wholesaleSnapshotSchema = new Schema(
  {
    buyerCode: String,
    businessName: String,
    buyerType: String,
    address: String,
    gstin: String,
    stateCode: String,
    drugLicenses: [{ formType: String, licenseNumber: String, validUntil: Date }],
    signedOrderRef: String,
    competentPersonName: String,
  },
  { _id: false }
);

const saleSchema = new Schema<ISale>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
    invoiceNumber: { type: String, required: true },
    documentTitle: { type: String, enum: ['TAX INVOICE', 'BILL OF SUPPLY', 'CASH MEMO'], default: 'TAX INVOICE' },
    saleType: { type: String, enum: ['RETAIL', 'WHOLESALE', 'ONLINE'], required: true, index: true },
    purchaseBasis: {
      type: String,
      enum: ['PRESCRIPTION_PROVIDED', 'SELF_PURCHASE_NO_PRESCRIPTION', 'WHOLESALE_B2B'],
      required: true,
      index: true,
    },
    handoverStatus: { type: String, enum: ['PENDING_HANDOVER', 'HANDED_OVER'], default: 'HANDED_OVER' },
    handedOverAt: Date,
    handedOverBy: { type: Schema.Types.ObjectId, ref: 'User' },
    pharmacySnapshot: {
      legalName: { type: String, required: true },
      branchName: { type: String, required: true },
      branchCode: { type: String, required: true },
      address: String,
      phone: String,
      gstin: String,
      stateCode: { type: String, required: true },
      drugLicenseNos: { type: [String], default: [] },
      wholesaleLicenseNos: { type: [String], default: [] },
      isCompositionScheme: { type: Boolean, default: false },
    },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', index: true },
    customerSnapshot: {
      customerCode: String,
      name: { type: String, required: true },
      phone: String,
      gstin: String,
      stateCode: { type: String, default: '19' },
      statutoryAddress: String,
    },
    prescriptionSnapshot: { type: prescriptionSnapshotSchema, default: undefined },
    wholesaleBuyerId: { type: Schema.Types.ObjectId, ref: 'WholesaleBuyer', index: true },
    wholesaleSnapshot: { type: wholesaleSnapshotSchema, default: undefined },
    items: [
      {
        productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
        productName: { type: String, required: true },
        strengthFormulation: String,
        manufacturer: { type: String, required: true },
        batchId: { type: Schema.Types.ObjectId, ref: 'InventoryBatch', required: true },
        batchNumber: { type: String, required: true },
        expiryDate: { type: Date, required: true },
        quantity: { type: Number, required: true },
        mrpPaise: { type: Number, required: true },
        originalUnitPricePaise: { type: Number, required: true },
        unitPricePaise: { type: Number, required: true },
        priceOverrideReason: String,
        priceOverrideBy: { type: Schema.Types.ObjectId, ref: 'User' },
        discountPaise: { type: Number, default: 0 },
        wacAtSalePaise: { type: Number, required: true },
        taxSnapshot: { type: Schema.Types.Mixed, required: true },
      },
    ],
    cartDiscountPaise: { type: Number, default: 0, min: 0 },
    subtotalPaise: { type: Number, required: true },
    totalTaxPaise: { type: Number, required: true },
    roundingPaise: { type: Number, default: 0 },
    grandTotalPaise: { type: Number, required: true },
    paymentTenders: [{ method: { type: String, required: true }, amountPaise: { type: Number, required: true, min: 1 } }],
    paidAmountPaise: { type: Number, required: true, min: 0 },
    changeReturnedPaise: { type: Number, default: 0, min: 0 },
    dueAmountPaise: { type: Number, required: true, min: 0 },
    refundedAmountPaise: { type: Number, default: 0, min: 0 },
    refundLiabilityPaise: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['COMPLETED', 'CANCELLED'], default: 'COMPLETED' },
    cancelledAt: Date,
    cancellationReason: String,
    cancellationCreditNoteNumber: String,
    accountingStatus: { type: String, enum: ['NOT_POSTED', 'POSTED', 'EXCLUDED'], default: 'NOT_POSTED' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

saleSchema.index({ branchId: 1, invoiceNumber: 1 }, { unique: true });
saleSchema.index({ organizationId: 1, purchaseBasis: 1, status: 1, createdAt: -1 });
export const SaleModel = mongoose.model<ISale>('Sale', saleSchema);

export interface ISaleReturn extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  saleId: Types.ObjectId;
  originalInvoiceNumber: string;
  creditNoteNumber: string;
  customerId?: Types.ObjectId;
  wholesaleBuyerId?: Types.ObjectId;
  items: Array<{
    saleLineId?: Types.ObjectId;
    productId: Types.ObjectId;
    productName: string;
    batchId: Types.ObjectId;
    batchNumber: string;
    quantityReturned: number;
    reversedTaxSnapshot: GstTaxSnapshot;
    returnAmountPaise: number;
  }>;
  totalReturnPaise: number;
  creditReversedPaise: number;
  refundPaidPaise: number;
  refundLiabilityPaise: number;
  refundMethod: PaymentMethod;
  reason: string;
  createdBy: Types.ObjectId;
}

const saleReturnSchema = new Schema<ISaleReturn>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
    saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
    originalInvoiceNumber: { type: String, required: true },
    creditNoteNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    wholesaleBuyerId: { type: Schema.Types.ObjectId, ref: 'WholesaleBuyer' },
    items: [
      {
        saleLineId: Schema.Types.ObjectId,
        productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
        productName: { type: String, required: true },
        batchId: { type: Schema.Types.ObjectId, ref: 'InventoryBatch', required: true },
        batchNumber: { type: String, required: true },
        quantityReturned: { type: Number, required: true, min: 1 },
        reversedTaxSnapshot: { type: Schema.Types.Mixed, required: true },
        returnAmountPaise: { type: Number, required: true, min: 0 },
      },
    ],
    totalReturnPaise: { type: Number, required: true, min: 0 },
    creditReversedPaise: { type: Number, default: 0, min: 0 },
    refundPaidPaise: { type: Number, default: 0, min: 0 },
    refundLiabilityPaise: { type: Number, default: 0, min: 0 },
    refundMethod: { type: String, required: true },
    reason: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

saleReturnSchema.index({ branchId: 1, creditNoteNumber: 1 }, { unique: true });
export const SaleReturnModel = mongoose.model<ISaleReturn>('SaleReturn', saleReturnSchema);