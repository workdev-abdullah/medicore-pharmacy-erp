import type { ClientSession } from 'mongoose';
import type { EffectiveRegulatoryDecision, LegalScheduleFlag, MedicineClassification } from '@medicore/shared-types';
import type { IProduct } from '../catalog/product.model.js';
import { RegulatoryRuleModel } from './regulatoryRule.model.js';

const CLASSIFICATION_RANK: Record<MedicineClassification, number> = {
  PROHIBITED_BANNED_WITHDRAWN: 100,
  UNKNOWN: 95,
  NDPS_CONTROLLED: 90,
  SCHEDULE_X: 85,
  LICENCE_RESTRICTED: 75,
  SCHEDULE_H1: 60,
  SCHEDULE_H: 50,
  NON_PRESCRIPTION: 10,
};

function moreRestrictive(a: MedicineClassification, b: MedicineClassification): MedicineClassification {
  return CLASSIFICATION_RANK[b] > CLASSIFICATION_RANK[a] ? b : a;
}

export const DEFAULT_CDSCO_REGULATORY_RULES = [
  {
    code: 'CDSCO_GSR_377E_2026_PREGABALIN_H1', version: 1,
    title: 'Pregabalin Schedule H1 Classification',
    description: 'G.S.R. 377(E) dated 13 May 2026 adding Pregabalin to Schedule H1 (180-day commencement -> effective 2026-11-09).',
    status: 'EFFECTIVE' as const, gazetteNotificationRef: 'G.S.R. 377(E)',
    gazetteDate: new Date('2026-05-13T00:00:00.000Z'), effectiveFrom: new Date('2026-11-09T00:00:00.000Z'),
    matchIngredients: ['pregabalin'], matchRuleCodes: ['CDSCO_GSR_377E_2026_PREGABALIN_H1'],
    classification: 'SCHEDULE_H1' as MedicineClassification, scheduleFlags: ['H1'] as LegalScheduleFlag[],
    prescriptionRequired: true, retailSaleRestricted: true, pharmacistSupervisionRequired: true,
    separateH1RegisterRequired: true, scheduleXDuplicateRetentionRequired: false, ndpsControlled: false,
    scheduleCPurchaserAddressRequired: false, qrTrackAndTraceRequired: false, licenseTypesRequired: ['FORM_20', 'FORM_21'],
  },
  {
    code: 'CDSCO_GSR_607E_2026_ALCOHOL_ORAL_H1', version: 1,
    title: 'High-Alcohol Oral Formulations (>12% v/v, >30ml) Schedule H1',
    description: 'G.S.R. 607(E) dated 8 July 2026 adding specified oral formulations >12% alcohol v/v in >30 ml containers to Schedule H1 (effective 2027-01-08).',
    status: 'FUTURE_DATED' as const, gazetteNotificationRef: 'G.S.R. 607(E)',
    gazetteDate: new Date('2026-07-08T00:00:00.000Z'), effectiveFrom: new Date('2027-01-08T00:00:00.000Z'),
    matchIngredients: [], matchRuleCodes: ['CDSCO_GSR_607E_2026_ALCOHOL_ORAL_H1'],
    minAlcoholPercentVv: 12.0001, minPackVolumeMl: 30.0001,
    classification: 'SCHEDULE_H1' as MedicineClassification, scheduleFlags: ['H1'] as LegalScheduleFlag[],
    prescriptionRequired: true, retailSaleRestricted: true, pharmacistSupervisionRequired: true,
    separateH1RegisterRequired: true, scheduleXDuplicateRetentionRequired: false, ndpsControlled: false,
    scheduleCPurchaserAddressRequired: false, qrTrackAndTraceRequired: false, licenseTypesRequired: ['FORM_20'],
  },
  {
    code: 'CDSCO_GSR_506E_2026_H2_QR_PHASE1', version: 1,
    title: 'Schedule H2 QR/Track-and-Trace (Effective 1 July 2027)',
    description: 'G.S.R. 506(E) dated 22 June 2026 Schedule H2 packaging QR/traceability requirement. Distinct from prescription-only status.',
    status: 'FUTURE_DATED' as const, gazetteNotificationRef: 'G.S.R. 506(E)',
    gazetteDate: new Date('2026-06-22T00:00:00.000Z'), effectiveFrom: new Date('2027-07-01T00:00:00.000Z'),
    matchIngredients: [], matchRuleCodes: ['CDSCO_GSR_506E_2026_H2_QR_PHASE1'],
    classification: 'NON_PRESCRIPTION' as MedicineClassification, scheduleFlags: ['H2'] as LegalScheduleFlag[],
    prescriptionRequired: false, retailSaleRestricted: false, pharmacistSupervisionRequired: false,
    separateH1RegisterRequired: false, scheduleXDuplicateRetentionRequired: false, ndpsControlled: false,
    scheduleCPurchaserAddressRequired: false, qrTrackAndTraceRequired: true, licenseTypesRequired: [],
  },
  {
    code: 'CDSCO_GSR_791E_2026_CCTV_DRAFT', version: 1,
    title: 'Draft Proposal — CCTV Monitoring (DRAFT — NOT EFFECTIVE)',
    description: 'G.S.R. 791(E) dated 8 September 2026 published as a DRAFT proposal. Never enforced until finalized Gazette commencement.',
    status: 'DRAFT' as const, gazetteNotificationRef: 'G.S.R. 791(E) (DRAFT)',
    gazetteDate: new Date('2026-09-08T00:00:00.000Z'), effectiveFrom: new Date('2099-01-01T00:00:00.000Z'),
    matchIngredients: [], matchRuleCodes: [],
    classification: 'NON_PRESCRIPTION' as MedicineClassification, scheduleFlags: [] as LegalScheduleFlag[],
    prescriptionRequired: false, retailSaleRestricted: false, pharmacistSupervisionRequired: false,
    separateH1RegisterRequired: false, scheduleXDuplicateRetentionRequired: false, ndpsControlled: false,
    scheduleCPurchaserAddressRequired: false, qrTrackAndTraceRequired: false, licenseTypesRequired: [],
  },
];

export async function seedDefaultRegulatoryRules(organizationId: string, session?: ClientSession) {
  for (const rule of DEFAULT_CDSCO_REGULATORY_RULES) {
    await RegulatoryRuleModel.updateOne(
      { organizationId, code: rule.code, version: rule.version },
      { $setOnInsert: { ...rule, organizationId } },
      { upsert: true, ...(session ? { session } : {}) }
    );
  }
}

export async function evaluateProductRegulatoryRules(
  organizationId: string,
  product: Pick<
    IProduct,
    | 'classification' | 'scheduleFlags' | 'prescriptionRequired' | 'retailSaleRestricted'
    | 'pharmacistSupervisionRequired' | 'separateH1RegisterRequired' | 'scheduleXDuplicateRetentionRequired'
    | 'ndpsControlled' | 'scheduleCPurchaserAddressRequired' | 'qrTrackAndTraceRequired'
    | 'alcoholPercentVv' | 'packVolumeMl' | 'activeIngredients' | 'regulatoryRuleCodes' | 'regulatoryVerified' | 'genericName'
  >,
  asOfDate: Date = new Date(),
  session?: ClientSession
): Promise<EffectiveRegulatoryDecision> {
  const flagSet = new Set<LegalScheduleFlag>(product.scheduleFlags ?? ['UNKNOWN']);
  const licenseSet = new Set<string>();
  const gazetteRefs = new Set<string>();

  let mostRestrictive: MedicineClassification = product.classification ?? 'UNKNOWN';
  if (flagSet.has('BANNED')) mostRestrictive = moreRestrictive(mostRestrictive, 'PROHIBITED_BANNED_WITHDRAWN');
  if (flagSet.has('NDPS') || product.ndpsControlled) mostRestrictive = moreRestrictive(mostRestrictive, 'NDPS_CONTROLLED');
  if (flagSet.has('X') || product.scheduleXDuplicateRetentionRequired) mostRestrictive = moreRestrictive(mostRestrictive, 'SCHEDULE_X');
  if (flagSet.has('H1') || product.separateH1RegisterRequired) mostRestrictive = moreRestrictive(mostRestrictive, 'SCHEDULE_H1');
  if (flagSet.has('H') || product.prescriptionRequired) mostRestrictive = moreRestrictive(mostRestrictive, 'SCHEDULE_H');
  if (!product.regulatoryVerified || flagSet.has('UNKNOWN')) mostRestrictive = moreRestrictive(mostRestrictive, 'UNKNOWN');

  let prescriptionRequired =
    Boolean(product.prescriptionRequired) || flagSet.has('H') || flagSet.has('H1') || flagSet.has('X') || flagSet.has('NDPS') ||
    ['SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'NDPS_CONTROLLED'].includes(mostRestrictive);
  let retailSaleRestricted = Boolean(product.retailSaleRestricted) || prescriptionRequired;
  let pharmacistSupervisionRequired = Boolean(product.pharmacistSupervisionRequired) || prescriptionRequired;
  let separateH1RegisterRequired = Boolean(product.separateH1RegisterRequired) || flagSet.has('H1') || mostRestrictive === 'SCHEDULE_H1';
  let scheduleXDuplicateRetentionRequired = Boolean(product.scheduleXDuplicateRetentionRequired) || flagSet.has('X') || mostRestrictive === 'SCHEDULE_X';
  let ndpsControlled = Boolean(product.ndpsControlled) || flagSet.has('NDPS') || mostRestrictive === 'NDPS_CONTROLLED';
  let scheduleCPurchaserAddressRequired = Boolean(product.scheduleCPurchaserAddressRequired);
  let qrTrackAndTraceRequired = Boolean(product.qrTrackAndTraceRequired);

  const q = RegulatoryRuleModel.find({
    organizationId,
    status: { $in: ['EFFECTIVE', 'FUTURE_DATED'] },
    effectiveFrom: { $lte: asOfDate },
    $or: [{ effectiveTo: { $exists: false } }, { effectiveTo: null }, { effectiveTo: { $gte: asOfDate } }],
  });
  if (session) q.session(session);
  const activeRules = await q.lean();

  const lowerIngredients = [...(product.activeIngredients ?? []), ...(product.genericName ? [product.genericName] : [])].map((s) => s.toLowerCase());
  const prodRuleCodes = new Set((product.regulatoryRuleCodes ?? []).map((c) => c.toUpperCase()));

  for (const rule of activeRules) {
    const codeMatch = rule.matchRuleCodes.some((c) => prodRuleCodes.has(c.toUpperCase()));
    const ingredientMatch = rule.matchIngredients.some((ing) => lowerIngredients.some((pIng) => pIng.includes(ing.toLowerCase())));
    const alcoholMatch =
      rule.minAlcoholPercentVv !== undefined && rule.minPackVolumeMl !== undefined &&
      (product.alcoholPercentVv ?? 0) >= rule.minAlcoholPercentVv && (product.packVolumeMl ?? 0) >= rule.minPackVolumeMl;

    if (!codeMatch && !ingredientMatch && !alcoholMatch) continue;

    mostRestrictive = moreRestrictive(mostRestrictive, rule.classification);
    for (const f of rule.scheduleFlags) flagSet.add(f);
    for (const lic of rule.licenseTypesRequired) licenseSet.add(lic);
    gazetteRefs.add(rule.gazetteNotificationRef);

    if (rule.prescriptionRequired) prescriptionRequired = true;
    if (rule.retailSaleRestricted) retailSaleRestricted = true;
    if (rule.pharmacistSupervisionRequired) pharmacistSupervisionRequired = true;
    if (rule.separateH1RegisterRequired) separateH1RegisterRequired = true;
    if (rule.scheduleXDuplicateRetentionRequired) scheduleXDuplicateRetentionRequired = true;
    if (rule.ndpsControlled) ndpsControlled = true;
    if (rule.scheduleCPurchaserAddressRequired) scheduleCPurchaserAddressRequired = true;
    if (rule.qrTrackAndTraceRequired) qrTrackAndTraceRequired = true;
  }

  let isBlocked = false;
  let blockReason: string | undefined;

  if (mostRestrictive === 'PROHIBITED_BANNED_WITHDRAWN') {
    isBlocked = true;
    blockReason = 'Prohibited, banned, or withdrawn medicine cannot be sold';
  } else if (mostRestrictive === 'UNKNOWN' || !product.regulatoryVerified) {
    isBlocked = true;
    blockReason = 'Medicine regulatory classification is UNKNOWN or unverified; cannot silently default to OTC';
  } else if (ndpsControlled || mostRestrictive === 'NDPS_CONTROLLED') {
    licenseSet.add('NDPS_AUTHORIZATION');
  } else if (scheduleXDuplicateRetentionRequired || mostRestrictive === 'SCHEDULE_X') {
    licenseSet.add('FORM_20F_SCHEDULE_X');
  }

  return {
    mostRestrictiveClassification: mostRestrictive,
    scheduleFlags: Array.from(flagSet),
    isBlocked, blockReason, prescriptionRequired, retailSaleRestricted, pharmacistSupervisionRequired,
    separateH1RegisterRequired, scheduleXDuplicateRetentionRequired, ndpsControlled,
    scheduleCPurchaserAddressRequired, qrTrackAndTraceRequired,
    licenseTypesRequired: Array.from(licenseSet),
    appliedGazetteRefs: Array.from(gazetteRefs),
    evaluatedAt: asOfDate.toISOString(),
  };
}
