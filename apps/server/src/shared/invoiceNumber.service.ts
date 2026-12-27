import mongoose, { type ClientSession, Schema, type Types } from 'mongoose';
import type { InvoiceDocType } from '@medicore/shared-types';
import { getIndianFinancialYear } from '@medicore/shared-utils';

const counterSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  branchId: { type: Schema.Types.ObjectId, ref: 'Branch', required: true },
  financialYear: { type: String, required: true },
  docType: { type: String, enum: ['RETAIL', 'WHOLESALE', 'CREDIT_NOTE', 'DEBIT_NOTE'], required: true },
  seq: { type: Number, default: 0 },
});
counterSchema.index({ branchId: 1, financialYear: 1, docType: 1 }, { unique: true });
export const InvoiceCounterModel = mongoose.model('InvoiceCounter', counterSchema);

export async function allocateInvoiceNumber(params: {
  organizationId: Types.ObjectId | string;
  branchId: Types.ObjectId | string;
  branchCode: string;
  docType: InvoiceDocType;
  date?: Date;
  session: ClientSession;
}): Promise<string> {
  const financialYear = getIndianFinancialYear(params.date ?? new Date());
  const counter = await InvoiceCounterModel.findOneAndUpdate(
    { organizationId: params.organizationId, branchId: params.branchId, financialYear, docType: params.docType },
    { $inc: { seq: 1 } },
    { upsert: true, new: true, session: params.session }
  );
  return `${params.branchCode.toUpperCase()}/${financialYear}/${params.docType}/${String(counter.seq).padStart(5, '0')}`;
}
