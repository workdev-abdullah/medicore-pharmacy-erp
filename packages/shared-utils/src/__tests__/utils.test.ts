import { describe, expect, it } from 'vitest';
import { getIndianFinancialYear } from '../date.js';
import { GstRuleEngine, calculateLineItemGst, reverseGstTaxSnapshotCumulative } from '../gst.js';
import { allocateDiscountAcrossSlices, calculateWeightedAverageCost, rupeesToPaise } from '../money.js';

describe('shared-utils core math, cumulative GST return rounding & IST financial year', () => {
  it('handles paise conversion and zero-stock-safe WAC', () => {
    expect(rupeesToPaise(19.99)).toBe(1999);
    expect(calculateWeightedAverageCost(0, 5000, 10, 6200)).toBe(6200);
    expect(calculateWeightedAverageCost(10, 1000, 10, 1200)).toBe(1100);
  });

  it('allocates discounts deterministically across multiple batch slices without losing paise', () => {
    const equal = allocateDiscountAcrossSlices([1000, 1000, 1000], 100);
    expect(equal).toEqual([34, 33, 33]);
    expect(equal.reduce((a, b) => a + b, 0)).toBe(100);

    const unequal = allocateDiscountAcrossSlices([3000, 7000], 333);
    expect(unequal).toEqual([100, 233]);
    expect(unequal.reduce((a, b) => a + b, 0)).toBe(333);
  });

  it('computes Indian Financial Year in Asia/Kolkata timezone around March 31 / April 1', () => {
    expect(getIndianFinancialYear(new Date('2026-03-31T18:29:59.000Z'))).toBe('2025-26');
    expect(getIndianFinancialYear(new Date('2026-03-31T18:30:01.000Z'))).toBe('2026-27');
  });

  it('guarantees zero rounding drift across cumulative partial returns (1 + 1 + 1 of 3)', () => {
    const orig = calculateLineItemGst({
      unitPricePaise: 1001, quantity: 3, taxRateBps: 1200,
      taxMode: 'INCLUSIVE', taxTreatment: 'TAXABLE', supplyType: 'B2C',
      branchStateCode: '19', placeOfSupplyStateCode: '19',
    });
    const r1 = reverseGstTaxSnapshotCumulative(orig, 3, 0, 1);
    const r2 = reverseGstTaxSnapshotCumulative(orig, 3, 1, 1);
    const r3 = reverseGstTaxSnapshotCumulative(orig, 3, 2, 1);

    expect(-(r1.lineTotalPaise + r2.lineTotalPaise + r3.lineTotalPaise)).toBe(orig.lineTotalPaise);
    expect(-(r1.taxableValuePaise + r2.taxableValuePaise + r3.taxableValuePaise)).toBe(orig.taxableValuePaise);
    expect(-(r1.cgstPaise + r2.cgstPaise + r3.cgstPaise)).toBe(orig.cgstPaise);
    expect(-(r1.sgstPaise + r2.sgstPaise + r3.sgstPaise)).toBe(orig.sgstPaise);
  });

  it('applies configurable GST rule engine overrides cleanly', () => {
    const engine = new GstRuleEngine([{ id: 'med-5', hsnSacPrefix: '3004', rateBps: 500, priority: 10 }]);
    const res = engine.calculateLine({
      unitPricePaise: 10000, quantity: 1, taxRateBps: 1200, hsnSacCode: '300490',
      taxMode: 'EXCLUSIVE', taxTreatment: 'TAXABLE', supplyType: 'B2B',
      branchStateCode: '19', placeOfSupplyStateCode: '27',
    });
    expect(res.rateBps).toBe(500);
    expect(res.igstPaise).toBe(500);
  });
});
