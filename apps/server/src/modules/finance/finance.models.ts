import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { CashRegisterStatus, PaymentDirection, PaymentEntryType, PaymentMethod } from '@medicore/shared-types';
import { enforceAppendOnlyImmutability } from '../../shared/immutability.js';

export interface IPayment extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  direction: PaymentDirection;
  entryType: PaymentEntryType;
  method: PaymentMethod;
  amountPaise: number;
  referenceType?: string;
  referenceId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  supplierId?: Types.ObjectId;
  createdBy: Types.ObjectId;
}

const paymentSchema = new Schema<IPayment>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  direction: { type: String, enum: ['IN', 'OUT'], required: true },
  entryType: { type: String, enum: ['PAYMENT', 'REFUND', 'REVERSAL', 'ADVANCE'], default: 'PAYMENT' },
  method: { type: String, required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  referenceType: String,
  referenceId: Schema.Types.ObjectId,
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
  supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier' },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

enforceAppendOnlyImmutability(paymentSchema, 'Payment');
export const PaymentModel = mongoose.model<IPayment>('Payment', paymentSchema);

export interface IPaymentAllocation extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  paymentId: Types.ObjectId;
  targetType: 'SALE' | 'PURCHASE' | 'CREDIT_NOTE' | 'REFUND_LIABILITY';
  targetId: Types.ObjectId;
  allocatedPaise: number;
  createdBy: Types.ObjectId;
}

const allocationSchema = new Schema<IPaymentAllocation>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  paymentId: { type: Schema.Types.ObjectId, ref: 'Payment', required: true, index: true },
  targetType: { type: String, enum: ['SALE', 'PURCHASE', 'CREDIT_NOTE', 'REFUND_LIABILITY'], required: true },
  targetId: { type: Schema.Types.ObjectId, required: true, index: true },
  allocatedPaise: { type: Number, required: true, validate: { validator: (v: number) => v !== 0, message: 'allocatedPaise cannot be 0' } },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

enforceAppendOnlyImmutability(allocationSchema, 'PaymentAllocation');
export const PaymentAllocationModel = mongoose.model<IPaymentAllocation>('PaymentAllocation', allocationSchema);

/**
 * Part 7 #10: Tracks unpaid portion of an approved refund (partial refund payable liability)
 * so remaining refund balance can be settled cleanly later in a transactional settlement.
 */
export interface IRefundLiability extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  saleId: Types.ObjectId;
  saleReturnId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  originalAmountPaise: number;
  settledAmountPaise: number;
  remainingAmountPaise: number;
  status: 'OPEN' | 'PARTIALLY_SETTLED' | 'SETTLED';
  reason: string;
  createdBy: Types.ObjectId;
}

const refundLiabilitySchema = new Schema<IRefundLiability>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  saleId: { type: Schema.Types.ObjectId, ref: 'Sale', required: true, index: true },
  saleReturnId: { type: Schema.Types.ObjectId, ref: 'SaleReturn' },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
  originalAmountPaise: { type: Number, required: true, min: 1 },
  settledAmountPaise: { type: Number, default: 0, min: 0 },
  remainingAmountPaise: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['OPEN', 'PARTIALLY_SETTLED', 'SETTLED'], default: 'OPEN', index: true },
  reason: { type: String, required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

export const RefundLiabilityModel = mongoose.model<IRefundLiability>('RefundLiability', refundLiabilitySchema);

export interface ICashRegisterSession extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  registerId: string;
  openedBy: Types.ObjectId;
  openedAt: Date;
  openingCashPaise: number;
  closedAt?: Date;
  closedBy?: Types.ObjectId;
  closingCashPaise?: number;
  expectedCashPaise?: number;
  variancePaise?: number;
  varianceReason?: string;
  notes?: string;
  status: CashRegisterStatus;
}

const registerSchema = new Schema<ICashRegisterSession>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  registerId: { type: String, required: true, default: 'POS-01' },
  openedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  openedAt: { type: Date, default: Date.now },
  openingCashPaise: { type: Number, required: true, min: 0 },
  closedAt: Date,
  closedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  closingCashPaise: Number,
  expectedCashPaise: Number,
  variancePaise: Number,
  varianceReason: String,
  notes: String,
  status: { type: String, enum: ['OPEN', 'CLOSED'], default: 'OPEN' },
}, { timestamps: true });

registerSchema.index({ branchId: 1, registerId: 1 }, { unique: true, partialFilterExpression: { status: 'OPEN' } });
export const CashRegisterModel = mongoose.model<ICashRegisterSession>('CashRegisterSession', registerSchema);

export interface ICashRegisterMovement extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  sessionId: Types.ObjectId;
  direction: 'IN' | 'OUT';
  amountPaise: number;
  reason: string;
  paymentId?: Types.ObjectId;
  createdBy: Types.ObjectId;
}

const registerMovementSchema = new Schema<ICashRegisterMovement>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  sessionId: { type: Schema.Types.ObjectId, ref: 'CashRegisterSession', required: true, index: true },
  direction: { type: String, enum: ['IN', 'OUT'], required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true },
  paymentId: { type: Schema.Types.ObjectId, ref: 'Payment' },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

enforceAppendOnlyImmutability(registerMovementSchema, 'CashRegisterMovement');
export const CashRegisterMovementModel = mongoose.model<ICashRegisterMovement>('CashRegisterMovement', registerMovementSchema);

export interface IExpense extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  category: string;
  description: string;
  amountPaise: number;
  paymentMethod: PaymentMethod;
  expenseDate: Date;
  createdBy: Types.ObjectId;
}

const expenseSchema = new Schema<IExpense>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  category: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  amountPaise: { type: Number, required: true, min: 1 },
  paymentMethod: { type: String, default: 'CASH' },
  expenseDate: { type: Date, default: Date.now },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

export const ExpenseModel = mongoose.model<IExpense>('Expense', expenseSchema);

export interface ICashRegisterAdjustment extends Document {
  organizationId: Types.ObjectId; branchId: Types.ObjectId; sessionId: Types.ObjectId;
  direction: 'IN' | 'OUT'; amountPaise: number; reason: string; createdBy: Types.ObjectId;
}
const regAdjSchema = new Schema<ICashRegisterAdjustment>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  sessionId: { type: Schema.Types.ObjectId, ref: 'CashRegisterSession', required: true, index: true },
  direction: { type: String, enum: ['IN', 'OUT'], required: true },
  amountPaise: { type: Number, required: true, min: 1 },
  reason: { type: String, required: true, trim: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });
enforceAppendOnlyImmutability(regAdjSchema, 'CashRegisterAdjustment');
export const CashRegisterAdjustmentModel = mongoose.model<ICashRegisterAdjustment>('CashRegisterAdjustment', regAdjSchema);
