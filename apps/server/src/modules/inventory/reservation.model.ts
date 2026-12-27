import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { ReservationStatus } from '@medicore/shared-types';

export interface IInventoryReservation extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  batchId: Types.ObjectId;
  quantityReserved: number;
  quantityFulfilled: number;
  quantityReleased: number;
  status: ReservationStatus;
  referenceType: 'ONLINE_ORDER' | 'WHOLESALE_ORDER' | 'MANUAL';
  referenceId?: Types.ObjectId;
  customerId?: Types.ObjectId;
  expiresAt: Date;
  auditHistory: Array<{
    action: string;
    quantityDelta: number;
    reason?: string;
    actorUserId?: Types.ObjectId;
    at: Date;
  }>;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IInventoryReservation>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  batchId: { type: Schema.Types.ObjectId, ref: 'InventoryBatch', required: true, index: true },
  quantityReserved: { type: Number, required: true, min: 1 },
  quantityFulfilled: { type: Number, default: 0, min: 0 },
  quantityReleased: { type: Number, default: 0, min: 0 },
  status: {
    type: String,
    enum: ['ACTIVE', 'PARTIALLY_FULFILLED', 'FULFILLED', 'CANCELLED', 'REJECTED', 'EXPIRED'],
    default: 'ACTIVE',
    index: true,
  },
  referenceType: { type: String, enum: ['ONLINE_ORDER', 'WHOLESALE_ORDER', 'MANUAL'], default: 'MANUAL' },
  referenceId: Schema.Types.ObjectId,
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
  expiresAt: { type: Date, required: true, index: true },
  auditHistory: [{
    action: { type: String, required: true },
    quantityDelta: { type: Number, required: true },
    reason: String,
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    at: { type: Date, default: () => new Date() },
  }],
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

schema.index({ organizationId: 1, branchId: 1, batchId: 1, status: 1 });
export const InventoryReservationModel = mongoose.model<IInventoryReservation>('InventoryReservation', schema);
