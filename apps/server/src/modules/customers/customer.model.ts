import crypto from 'node:crypto';
import mongoose, { type Document, Schema, type Types } from 'mongoose';
import type { CustomerType } from '@medicore/shared-types';

/**
 * Customer / Billing Contact Master:
 * - Default retail counter requires ONLY Name + Mobile Number (non-unique!).
 * - Multiple family members may share one mobile number without merging.
 * - NO mandatory DOB, age, gender, email, home address, diagnosis, or medical history.
 */
export interface ICustomer extends Document {
  organizationId: Types.ObjectId;
  customerCode: string;
  name: string;
  type: CustomerType;
  phoneNormalized?: string;
  email?: string;
  gstin?: string;
  stateCode: string;
  address?: string;
  creditLimitPaise: number;
  creditBalancePaise: number;
  advanceBalancePaise: number;
  isActive: boolean;
}

const schema = new Schema<ICustomer>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  customerCode: {
    type: String,
    required: true,
    default: () => `CUS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
  },
  name: { type: String, required: true, trim: true },
  type: { type: String, enum: ['RETAIL', 'WHOLESALE'], default: 'RETAIL' },
  phoneNormalized: { type: String, index: true }, // Explicitly NON-UNIQUE
  email: { type: String, trim: true },
  gstin: { type: String, trim: true, uppercase: true },
  stateCode: { type: String, default: '19' },
  address: { type: String, trim: true },
  creditLimitPaise: { type: Number, default: 0, min: 0 },
  creditBalancePaise: { type: Number, default: 0, min: 0 },
  advanceBalancePaise: { type: Number, default: 0, min: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

schema.index({ organizationId: 1, customerCode: 1 }, { unique: true });
schema.index({ organizationId: 1, name: 1 });
export const CustomerModel = mongoose.model<ICustomer>('Customer', schema);

/**
 * Part 7 #15: Branch-scoped customer balance so Branch A sales/collections
 * never corrupt Branch B's branch-level receivables/advances.
 */
export interface ICustomerBranchBalance extends Document {
  organizationId: Types.ObjectId;
  branchId: Types.ObjectId;
  customerId: Types.ObjectId;
  creditBalancePaise: number;
  advanceBalancePaise: number;
}

const branchBalSchema = new Schema<ICustomerBranchBalance>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true, index: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  creditBalancePaise: { type: Number, default: 0, min: 0 },
  advanceBalancePaise: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

branchBalSchema.index({ branchId: 1, customerId: 1 }, { unique: true });
export const CustomerBranchBalanceModel = mongoose.model<ICustomerBranchBalance>('CustomerBranchBalance', branchBalSchema);
