import type { GstLineCalculationInput, GstRule, GstScope, GstTaxSnapshot } from '@medicore/shared-types';
import { assertSafeInteger, roundHalfUp } from './money.js';

export class GstRuleEngine {
  private readonly rules: GstRule[];

  constructor(rules: GstRule[] = []) {
    this.rules = [...rules].sort((a, b) => b.priority - a.priority);
  }

  resolveRateBps(input: Pick<GstLineCalculationInput, 'hsnSacCode' | 'taxTreatment' | 'supplyType' | 'taxRateBps'>): number {
    if (input.taxTreatment !== 'TAXABLE') return 0;
    for (const rule of this.rules) {
      if (rule.taxTreatment && rule.taxTreatment !== input.taxTreatment) continue;
      if (rule.supplyType && rule.supplyType !== input.supplyType) continue;
      if (rule.hsnSacPrefix && (!input.hsnSacCode || !input.hsnSacCode.startsWith(rule.hsnSacPrefix))) continue;
      return rule.rateBps;
    }
    return input.taxRateBps;
  }

  resolveScope(input: Pick<
    GstLineCalculationInput,
    'taxTreatment' | 'supplyType' | 'branchStateCode' | 'placeOfSupplyStateCode' | 'isBranchCompositionScheme' | 'supplierGstStatus'
  >): GstScope {
    if (
      input.isBranchCompositionScheme ||
      input.supplierGstStatus === 'COMPOSITION' ||
      input.supplierGstStatus === 'UNREGISTERED' ||
      input.taxTreatment !== 'TAXABLE'
    ) {
      return 'NONE';
    }
    if (input.supplyType === 'EXPORT' || input.supplyType === 'SEZ') return 'INTER_STATE';
    return input.branchStateCode.trim().toUpperCase() === input.placeOfSupplyStateCode.trim().toUpperCase()
      ? 'INTRA_STATE'
      : 'INTER_STATE';
  }

  calculateLine(input: GstLineCalculationInput): GstTaxSnapshot {
    assertSafeInteger(input.unitPricePaise, 'unitPricePaise');
    assertSafeInteger(input.quantity, 'quantity');
    assertSafeInteger(input.taxRateBps, 'taxRateBps');
    if (input.unitPricePaise < 0) throw new Error('unitPricePaise cannot be negative');
    if (input.quantity <= 0) throw new Error('quantity must be greater than 0');

    const grossBeforeDiscountPaise = input.unitPricePaise * input.quantity;
    const discountPaise =
      input.discountPaise !== undefined
        ? input.discountPaise
        : input.discountBps !== undefined
          ? roundHalfUp((grossBeforeDiscountPaise * input.discountBps) / 10000)
          : 0;
    assertSafeInteger(discountPaise, 'discountPaise');
    if (discountPaise < 0 || discountPaise > grossBeforeDiscountPaise) {
      throw new Error('discountPaise must be between 0 and grossBeforeDiscountPaise');
    }

    const netBaseInputPaise = grossBeforeDiscountPaise - discountPaise;
    const gstScope = this.resolveScope(input);
    const configuredRateBps = this.resolveRateBps(input);
    const effectiveRateBps = gstScope === 'NONE' ? 0 : configuredRateBps;

    let taxableValuePaise: number;
    let totalTaxPaise: number;
    let lineTotalPaise: number;

    if (effectiveRateBps === 0) {
      taxableValuePaise = netBaseInputPaise;
      totalTaxPaise = 0;
      lineTotalPaise = netBaseInputPaise;
    } else if (input.taxMode === 'INCLUSIVE') {
      lineTotalPaise = netBaseInputPaise;
      taxableValuePaise = roundHalfUp((lineTotalPaise * 10000) / (10000 + effectiveRateBps));
      totalTaxPaise = lineTotalPaise - taxableValuePaise;
    } else {
      taxableValuePaise = netBaseInputPaise;
      totalTaxPaise = roundHalfUp((taxableValuePaise * effectiveRateBps) / 10000);
      lineTotalPaise = taxableValuePaise + totalTaxPaise;
    }

    let cgstRateBps = 0, sgstRateBps = 0, igstRateBps = 0;
    let cgstPaise = 0, sgstPaise = 0, igstPaise = 0;

    if (gstScope === 'INTRA_STATE' && effectiveRateBps > 0) {
      cgstRateBps = Math.floor(effectiveRateBps / 2);
      sgstRateBps = effectiveRateBps - cgstRateBps;
      cgstPaise = Math.floor(totalTaxPaise / 2);
      sgstPaise = totalTaxPaise - cgstPaise;
    } else if (gstScope === 'INTER_STATE' && effectiveRateBps > 0) {
      igstRateBps = effectiveRateBps;
      igstPaise = totalTaxPaise;
    }

    return {
      hsnSacCode: input.hsnSacCode,
      taxMode: input.taxMode,
      taxTreatment: input.taxTreatment,
      supplyType: input.supplyType,
      gstScope,
      rateBps: effectiveRateBps,
      cgstRateBps, sgstRateBps, igstRateBps,
      grossBeforeDiscountPaise, discountPaise, taxableValuePaise,
      cgstPaise, sgstPaise, igstPaise, totalTaxPaise, lineTotalPaise,
      reverseCharge: input.reverseCharge ?? false,
    };
  }

  /**
   * Cumulative-exact reversal for single or multiple partial returns against one sale line.
   * Computing `cumulativeTarget(prevQty + qtyNow) - cumulativeTarget(prevQty)` guarantees
   * zero rounding drift: returning 1+1+1 of qty 3 sums to the EXACT original line values!
   */
  reverseSnapshotCumulative(
    original: GstTaxSnapshot,
    originalQuantity: number,
    previouslyReturnedQuantity: number,
    quantityReturningNow: number
  ): GstTaxSnapshot {
    if (originalQuantity <= 0 || quantityReturningNow <= 0) {
      throw new Error('Quantities must be positive');
    }
    if (previouslyReturnedQuantity < 0 || previouslyReturnedQuantity + quantityReturningNow > originalQuantity) {
      throw new Error('Cumulative returned quantity exceeds original quantity');
    }

    const deltaFor = (origValue: number) => {
      const prevCum = roundHalfUp((origValue * previouslyReturnedQuantity) / originalQuantity);
      const nextCum = roundHalfUp((origValue * (previouslyReturnedQuantity + quantityReturningNow)) / originalQuantity);
      return -(nextCum - prevCum);
    };

    const cgstPaise = deltaFor(original.cgstPaise);
    const sgstPaise = deltaFor(original.sgstPaise);
    const igstPaise = deltaFor(original.igstPaise);
    const taxableValuePaise = deltaFor(original.taxableValuePaise);
    const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
    return {
      ...original,
      grossBeforeDiscountPaise: deltaFor(original.grossBeforeDiscountPaise),
      discountPaise: deltaFor(original.discountPaise),
      taxableValuePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      totalTaxPaise,
      lineTotalPaise: taxableValuePaise + totalTaxPaise,
      isReversed: true,
    };
  }

  reverseSnapshot(original: GstTaxSnapshot, returnRatio = 1): GstTaxSnapshot {
    if (returnRatio <= 0 || returnRatio > 1) throw new Error('returnRatio must be in (0, 1]');
    const scale = (v: number) => -roundHalfUp(v * returnRatio);
    const cgstPaise = scale(original.cgstPaise);
    const sgstPaise = scale(original.sgstPaise);
    const igstPaise = scale(original.igstPaise);
    const taxableValuePaise = scale(original.taxableValuePaise);
    const totalTaxPaise = cgstPaise + sgstPaise + igstPaise;
    return {
      ...original,
      grossBeforeDiscountPaise: scale(original.grossBeforeDiscountPaise),
      discountPaise: scale(original.discountPaise),
      taxableValuePaise,
      cgstPaise, sgstPaise, igstPaise,
      totalTaxPaise,
      lineTotalPaise: taxableValuePaise + totalTaxPaise,
      isReversed: true,
    };
  }
}

const defaultEngine = new GstRuleEngine();
export function calculateLineItemGst(input: GstLineCalculationInput): GstTaxSnapshot {
  return defaultEngine.calculateLine(input);
}
export function reverseGstTaxSnapshot(original: GstTaxSnapshot, returnRatio = 1): GstTaxSnapshot {
  return defaultEngine.reverseSnapshot(original, returnRatio);
}
export function reverseGstTaxSnapshotCumulative(
  original: GstTaxSnapshot,
  originalQuantity: number,
  previouslyReturnedQuantity: number,
  quantityReturningNow: number
): GstTaxSnapshot {
  return defaultEngine.reverseSnapshotCumulative(original, originalQuantity, previouslyReturnedQuantity, quantityReturningNow);
}
