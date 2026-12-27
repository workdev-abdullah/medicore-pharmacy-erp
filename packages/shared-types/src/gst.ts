import type { GstRegistrationStatus, GstScope, SupplyType, TaxMode, TaxTreatment } from './enums.js';

export interface GstRule {
  id: string;
  version?: number;
  hsnSacPrefix?: string;
  taxTreatment?: TaxTreatment;
  supplyType?: SupplyType;
  rateBps: number;
  priority: number;
}

export interface GstLineCalculationInput {
  unitPricePaise: number;
  quantity: number;
  discountPaise?: number;
  discountBps?: number;
  taxRateBps: number;
  taxMode: TaxMode;
  taxTreatment: TaxTreatment;
  supplyType: SupplyType;
  branchStateCode: string;
  placeOfSupplyStateCode: string;
  supplierGstStatus?: GstRegistrationStatus;
  customerGstStatus?: GstRegistrationStatus;
  branchGstin?: string;
  customerGstin?: string;
  isBranchCompositionScheme?: boolean;
  hsnSacCode?: string;
  reverseCharge?: boolean;
}

export interface GstTaxSnapshot {
  hsnSacCode?: string;
  taxMode: TaxMode;
  taxTreatment: TaxTreatment;
  supplyType: SupplyType;
  gstScope: GstScope;
  rateBps: number;
  cgstRateBps: number;
  sgstRateBps: number;
  igstRateBps: number;
  grossBeforeDiscountPaise: number;
  discountPaise: number;
  taxableValuePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxPaise: number;
  lineTotalPaise: number;
  reverseCharge?: boolean;
  isReversed?: boolean;
}
