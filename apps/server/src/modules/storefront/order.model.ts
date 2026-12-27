import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { OnlineOrderStatus } from '@medicore/shared-types';

export interface IOnlineOrder extends Document {
  organizationId: Types.ObjectId; branchId: Types.ObjectId; orderNumber: string;
  customerId?: Types.ObjectId; customerName: string; customerPhoneNormalized: string; accessTokenHash: string;
  fulfillmentType: 'BRANCH_PICKUP' | 'HOME_DELIVERY'; deliveryAddress?: string;
  containsRegulatedMedicines: boolean; status: OnlineOrderStatus;
  items: Array<{ productId: Types.ObjectId; productName: string; quantity: number; unitPricePaise: number; prescriptionRequired: boolean; reservationIds: Types.ObjectId[]; }>;
  estimatedTotalPaise: number; notes?: string; saleId?: Types.ObjectId; invoiceNumber?: string; cancellationReason?: string;
}

const orderSchema = new Schema<IOnlineOrder>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  orderNumber: { type: String, required: true, default: () => `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}` },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', index: true },
  customerName: { type: String, required: true, trim: true },
  customerPhoneNormalized: { type: String, required: true, index: true },
  accessTokenHash: { type: String, required: true, select: false },
  fulfillmentType: { type: String, enum: ['BRANCH_PICKUP', 'HOME_DELIVERY'], default: 'BRANCH_PICKUP' },
  deliveryAddress: String, containsRegulatedMedicines: { type: Boolean, default: false },
  status: { type: String, enum: ['PENDING_ACCEPTANCE', 'PENDING_PHARMACIST_VERIFICATION', 'CONFIRMED_READY_FOR_PICKUP', 'COMPLETED', 'CANCELLED', 'REJECTED'], default: 'PENDING_ACCEPTANCE', index: true },
  items: [{ productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true }, productName: { type: String, required: true }, quantity: { type: Number, required: true, min: 1 }, unitPricePaise: { type: Number, required: true, min: 0 }, prescriptionRequired: { type: Boolean, default: false }, reservationIds: [{ type: Schema.Types.ObjectId, ref: 'InventoryReservation' }] }],
  estimatedTotalPaise: { type: Number, required: true, min: 0 }, notes: String,
  saleId: { type: Schema.Types.ObjectId, ref: 'Sale' }, invoiceNumber: String, cancellationReason: String,
}, { timestamps: true });
orderSchema.index({ organizationId: 1, orderNumber: 1 }, { unique: true });
export const OnlineOrderModel = mongoose.model<IOnlineOrder>('OnlineOrder', orderSchema);

const otpSchema = new Schema({
  phoneNormalized: { type: String, required: true, index: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const CustomerOtpModel = mongoose.model('CustomerOtp', otpSchema);
