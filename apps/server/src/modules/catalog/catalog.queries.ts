import type { ClientSession } from 'mongoose';
import { ProductModel } from './product.model.js';

export async function findActiveProductForOrg(organizationId: string, productId: string, session?: ClientSession) {
  const q = ProductModel.findOne({ _id: productId, organizationId, isActive: true });
  if (session) q.session(session);
  return q.lean();
}
