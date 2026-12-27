import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { DisposalSourceState } from '@medicore/shared-types';
import { enforceAppendOnlyImmutability } from '../../shared/immutability.js';

export interface IStockDisposal extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  productId: Types.ObjectId;
  batchId: Types.ObjectId;
  sourceState: DisposalSourceState;
  quantity: number;
  unitCostPaise: number;
  totalLossPaise: number;
  disposalMethod: string;
  reason: string;
  movementId: Types.ObjectId;
  approvedBy: Types.ObjectId;
  createdBy: Types.ObjectId;
}

const schema = new Schema<IStockDisposal>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
  batchId: { type: Schema.Types.ObjectId, ref: 'InventoryBatch', required: true, index: true },
  sourceState: { type: String, enum: ['DAMAGED', 'EXPIRED', 'QUARANTINED'], required: true },
  quantity: { type: Number, required: true, min: 1 },
  unitCostPaise: { type: Number, required: true, min: 0 },
  totalLossPaise: { type: Number, required: true, min: 0 },
  disposalMethod: { type: String, required: true, trim: true },
  reason: { type: String, required: true, trim: true },
  movementId: { type: Schema.Types.ObjectId, ref: 'InventoryMovement', required: true },
  approvedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

enforceAppendOnlyImmutability(schema, 'StockDisposal');
export const StockDisposalModel = mongoose.model<IStockDisposal>('StockDisposal', schema);
