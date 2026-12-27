import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { InventoryMovementType } from '@medicore/shared-types';
import { enforceAppendOnlyImmutability } from '../../shared/immutability.js';

export interface IInventoryMovement extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  batchId: Types.ObjectId;
  type: InventoryMovementType;
  qtyOnHandDelta: number;
  qtyReservedDelta: number;
  qtyQuarantinedDelta: number;
  qtyDamagedDelta: number;
  qtyExpiredDelta: number;
  unitCostPaise: number;
  referenceType?: string;
  referenceId?: Types.ObjectId;
  reason?: string;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IInventoryMovement>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  batchId: { type: Schema.Types.ObjectId, ref: 'InventoryBatch', required: true, index: true },
  type: { type: String, required: true },
  qtyOnHandDelta: { type: Number, default: 0 },
  qtyReservedDelta: { type: Number, default: 0 },
  qtyQuarantinedDelta: { type: Number, default: 0 },
  qtyDamagedDelta: { type: Number, default: 0 },
  qtyExpiredDelta: { type: Number, default: 0 },
  unitCostPaise: { type: Number, default: 0 },
  referenceType: String,
  referenceId: Schema.Types.ObjectId,
  reason: String,
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

enforceAppendOnlyImmutability(schema, 'InventoryMovement');
export const InventoryMovementModel = mongoose.model<IInventoryMovement>('InventoryMovement', schema);
