import { describe, expect, it } from 'vitest';
import { createProductSchema, createSaleSchema } from '../schemas.js';

describe('shared-validation schemas', () => {
  it('validates product and sale payloads', () => {
    expect(createProductSchema.safeParse({
      name: 'Paracetamol 650mg', sku: 'PARA650', mrpPaise: 3000,
      defaultRetailPricePaise: 3000, defaultWholesalePricePaise: 2400,
    }).success).toBe(true);

    expect(createSaleSchema.safeParse({
      saleType: 'RETAIL',
      items: [{ productId: '507f1f77bcf86cd799439011', batchId: '507f1f77bcf86cd799439012', quantity: 2 }],
    }).success).toBe(true);
  });
});
