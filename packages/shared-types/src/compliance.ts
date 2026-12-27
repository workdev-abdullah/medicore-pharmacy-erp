import type { LegalScheduleFlag, MedicineClassification, RegulatoryRuleStatus } from './enums.js';

export interface EffectiveRegulatoryDecision {
  mostRestrictiveClassification: MedicineClassification;
  scheduleFlags: LegalScheduleFlag[];
  isBlocked: boolean;
  blockReason?: string;
  prescriptionRequired: boolean;
  retailSaleRestricted: boolean;
  pharmacistSupervisionRequired: boolean;
  separateH1RegisterRequired: boolean;
  scheduleXDuplicateRetentionRequired: boolean;
  ndpsControlled: boolean;
  scheduleCPurchaserAddressRequired: boolean;
  qrTrackAndTraceRequired: boolean;
  licenseTypesRequired: string[];
  appliedGazetteRefs: string[];
  evaluatedAt: string;
}

export interface RegulatoryRuleSummary {
  code: string;
  title: string;
  status: RegulatoryRuleStatus;
  gazetteNotificationRef: string;
  gazetteDate: string;
  effectiveFrom: string;
  effectiveTo?: string;
  classification: MedicineClassification;
  scheduleFlags: LegalScheduleFlag[];
  prescriptionRequired: boolean;
  separateH1RegisterRequired: boolean;
  scheduleXDuplicateRetentionRequired: boolean;
  qrTrackAndTraceRequired: boolean;
}
