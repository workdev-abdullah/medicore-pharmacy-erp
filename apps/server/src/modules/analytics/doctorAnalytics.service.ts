import mongoose from 'mongoose';
import { SaleModel } from '../sales/sale.models.js';

function extractScheduleTag(item: any): string {
  const raw =
    item?.schedule ??
    item?.drugSchedule ??
    item?.scheduleClass ??
    item?.regulatorySchedule ??
    item?.scheduleType ??
    '';
  return String(raw).trim().toUpperCase();
}

/**
 * Pharmacy Dispensing Analytics by Doctor:
 * - Counts ONLY completed sales with purchaseBasis === 'PRESCRIPTION_PROVIDED' (excludes self-purchase & cancelled).
 * - Each completed sale counts as ONE dispensing event regardless of how many medicine lines or batch slices it contains.
 * - Uses stable internal `patientId` to compute unique patients and repeat pharmacy patients (>=2 separate dispensing events).
 * - Separates VERIFIED, UNVERIFIED, and UNKNOWN prescriber activity.
 * - Aggregate reporting by default (no patient PII exposed; no commission/kickback tracking).
 */
export async function getDoctorDispensingAnalytics(params: {
  organizationId: string;
  branchId?: string;
  fromDate?: Date;
  toDate?: Date;
  granularity?: 'monthly' | 'quarterly' | 'yearly';
}) {
  const match: Record<string, unknown> = {
    organizationId: new mongoose.Types.ObjectId(params.organizationId),
    status: 'COMPLETED',
    purchaseBasis: 'PRESCRIPTION_PROVIDED',
  };
  if (params.branchId) {
    match.branchId = new mongoose.Types.ObjectId(params.branchId);
  }
  if (params.fromDate || params.toDate) {
    const range: Record<string, Date> = {};
    if (params.fromDate) range.$gte = params.fromDate;
    if (params.toDate) range.$lte = params.toDate;
    match.createdAt = range;
  }

  const sales = await SaleModel.find(match)
    .select('branchId createdAt grandTotalPaise subtotalPaise prescriptionSnapshot items')
    .lean();

  interface DoctorBucket {
    prescriberKey: string;
    prescriberId?: string;
    prescriberName: string;
    prescriberRegNo?: string;
    verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN';
    dispensingEventCount: number;
    totalDispensedValuePaise: number;
    scheduleH1Events: number;
    controlledEvents: number;
    lastDispensedAt: Date;
    patientEventCounts: Map<string, number>;
    medicineCounts: Map<string, { dispensingEvents: number; totalQty: number }>;
    branchCounts: Map<string, number>;
    periodTrends: Map<string, { events: number; valuePaise: number }>;
  }

  const buckets = new Map<string, DoctorBucket>();
  const globalPatientEventCounts = new Map<string, number>();
  const globalMedicineCounts = new Map<string, { dispensingEvents: number; totalQty: number; doctorKeys: Set<string> }>();
  const globalPeriodTrends = new Map<string, { period: string; events: number; valuePaise: number }>();

  let totalDispensedValuePaise = 0;
  let totalScheduleH1Events = 0;
  let totalControlledEvents = 0;

  const toPeriodKey = (d: Date) => {
    const dt = new Date(d);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    if (params.granularity === 'yearly') return `${y}`;
    if (params.granularity === 'quarterly') return `${y}-Q${Math.ceil(m / 3)}`;
    return `${y}-${String(m).padStart(2, '0')}`;
  };

  for (const sale of sales) {
    const snap = sale.prescriptionSnapshot as any;
    const verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN' =
      snap?.prescriberVerificationStatus === 'VERIFIED' || snap?.prescriberVerificationStatus === 'UNVERIFIED'
        ? snap.prescriberVerificationStatus
        : 'UNKNOWN';
    const prescriberIdStr = snap?.prescriberId ? String(snap.prescriberId) : undefined;
    const prescriberName = String(snap?.prescriberName || 'Unknown Prescriber').trim() || 'Unknown Prescriber';
    const key = prescriberIdStr ? `ID:${prescriberIdStr}` : `UNK:${prescriberName.toLowerCase()}`;

    const saleDate = new Date((sale as any).createdAt ?? Date.now());
    const saleValuePaise = Number((sale as any).grandTotalPaise ?? 0);
    totalDispensedValuePaise += saleValuePaise;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        prescriberKey: key,
        prescriberId: prescriberIdStr,
        prescriberName,
        prescriberRegNo: snap?.prescriberRegNo,
        verificationStatus,
        dispensingEventCount: 0,
        totalDispensedValuePaise: 0,
        scheduleH1Events: 0,
        controlledEvents: 0,
        lastDispensedAt: saleDate,
        patientEventCounts: new Map(),
        medicineCounts: new Map(),
        branchCounts: new Map(),
        periodTrends: new Map(),
      };
      buckets.set(key, bucket);
    }

    // One sale = ONE dispensing event (multiple lines/batch slices do NOT inflate visits)
    bucket.dispensingEventCount += 1;
    bucket.totalDispensedValuePaise += saleValuePaise;
    if (saleDate > bucket.lastDispensedAt) bucket.lastDispensedAt = saleDate;

    if (snap?.patientId) {
      const pid = String(snap.patientId);
      bucket.patientEventCounts.set(pid, (bucket.patientEventCounts.get(pid) ?? 0) + 1);
      globalPatientEventCounts.set(pid, (globalPatientEventCounts.get(pid) ?? 0) + 1);
    }

    const branchKey = String(sale.branchId);
    bucket.branchCounts.set(branchKey, (bucket.branchCounts.get(branchKey) ?? 0) + 1);

    const pKey = toPeriodKey(saleDate);
    const pt = bucket.periodTrends.get(pKey) ?? { events: 0, valuePaise: 0 };
    pt.events += 1;
    pt.valuePaise += saleValuePaise;
    bucket.periodTrends.set(pKey, pt);

    const gpt = globalPeriodTrends.get(pKey) ?? { period: pKey, events: 0, valuePaise: 0 };
    gpt.events += 1;
    gpt.valuePaise += saleValuePaise;
    globalPeriodTrends.set(pKey, gpt);

    // Deduplicate batch slices of same medicine within one sale while summing dispensed qty
    const saleMedQty = new Map<string, number>();
    let saleHasH1 = Boolean(snap?.isScheduleH1 || snap?.hasScheduleH1);
    let saleHasControlled = false;

    for (const item of sale.items ?? []) {
      const medName = String((item as any).productName ?? '').trim();
      if (medName) {
        saleMedQty.set(medName, (saleMedQty.get(medName) ?? 0) + Number((item as any).quantity ?? 0));
      }
      const schedTag = extractScheduleTag(item);
      if (schedTag === 'H1' || schedTag === 'SCHEDULE_H1' || Boolean((item as any).isScheduleH1)) {
        saleHasH1 = true;
      }
      if (
        schedTag === 'X' ||
        schedTag === 'SCHEDULE_X' ||
        schedTag === 'NRX' ||
        schedTag === 'NRS' ||
        schedTag === 'NDPS' ||
        Boolean((item as any).isNarcotic) ||
        /\b(NRX|NRS)\b/i.test(medName)
      ) {
        saleHasControlled = true;
      }
    }

    if (saleHasH1) {
      bucket.scheduleH1Events += 1;
      totalScheduleH1Events += 1;
    }
    if (saleHasControlled) {
      bucket.controlledEvents += 1;
      totalControlledEvents += 1;
    }

    for (const [medName, qty] of saleMedQty.entries()) {
      const mc = bucket.medicineCounts.get(medName) ?? { dispensingEvents: 0, totalQty: 0 };
      mc.dispensingEvents += 1;
      mc.totalQty += qty;
      bucket.medicineCounts.set(medName, mc);

      const gmc = globalMedicineCounts.get(medName) ?? { dispensingEvents: 0, totalQty: 0, doctorKeys: new Set<string>() };
      gmc.dispensingEvents += 1;
      gmc.totalQty += qty;
      gmc.doctorKeys.add(key);
      globalMedicineCounts.set(medName, gmc);
    }
  }

  const formatBucket = (b: DoctorBucket) => {
    const uniquePatientCount = b.patientEventCounts.size;
    let repeatPatientCount = 0;
    for (const count of b.patientEventCounts.values()) {
      if (count >= 2) repeatPatientCount += 1;
    }

    const repeatRatePercent =
      uniquePatientCount > 0 ? Math.round((repeatPatientCount / uniquePatientCount) * 10000) / 100 : 0;
    const avgDispensingValuePaise =
      b.dispensingEventCount > 0 ? Math.round(b.totalDispensedValuePaise / b.dispensingEventCount) : 0;

    const topMedicines = Array.from(b.medicineCounts.entries())
      .map(([medicineName, stats]) => ({
        medicineName,
        dispensingEvents: stats.dispensingEvents,
        totalQty: stats.totalQty,
      }))
      .sort((a, b) => b.dispensingEvents - a.dispensingEvents)
      .slice(0, 10);

    const sortedTrends = Array.from(b.periodTrends.entries()).sort((a, b) => a[0].localeCompare(b[0]));

    return {
      prescriberKey: b.prescriberKey,
      prescriberId: b.prescriberId,
      prescriberName: b.prescriberName,
      prescriberRegNo: b.prescriberRegNo,
      verificationStatus: b.verificationStatus,
      dispensingEventCount: b.dispensingEventCount,
      totalDispensedValuePaise: b.totalDispensedValuePaise,
      avgDispensingValuePaise,
      uniquePatientCount,
      repeatPatientCount,
      repeatRatePercent,
      scheduleH1Events: b.scheduleH1Events,
      controlledEvents: b.controlledEvents,
      lastDispensedAt: b.lastDispensedAt,
      topMedicines,
      branchBreakdown: Object.fromEntries(b.branchCounts.entries()),
      trends: Object.fromEntries(sortedTrends.map(([k, v]) => [k, v.events])),
      trendDetails: sortedTrends.map(([period, v]) => ({ period, events: v.events, valuePaise: v.valuePaise })),
    };
  };

  const all = Array.from(buckets.values())
    .map(formatBucket)
    .sort((a, b) => b.dispensingEventCount - a.dispensingEventCount || b.totalDispensedValuePaise - a.totalDispensedValuePaise);

  const verifiedPrescribers = all.filter((d) => d.verificationStatus === 'VERIFIED');
  const unverifiedPrescribers = all.filter((d) => d.verificationStatus === 'UNVERIFIED');
  const unknownPrescribers = all.filter((d) => d.verificationStatus === 'UNKNOWN');

  let overallRepeatPatients = 0;
  for (const count of globalPatientEventCounts.values()) {
    if (count >= 2) overallRepeatPatients += 1;
  }
  const overallUniquePatients = globalPatientEventCounts.size;
  const overallRepeatRatePercent =
    overallUniquePatients > 0 ? Math.round((overallRepeatPatients / overallUniquePatients) * 10000) / 100 : 0;

  const topPrescribedMedicines = Array.from(globalMedicineCounts.entries())
    .map(([medicineName, stats]) => ({
      medicineName,
      dispensingEvents: stats.dispensingEvents,
      totalQty: stats.totalQty,
      prescriberCount: stats.doctorKeys.size,
    }))
    .sort((a, b) => b.dispensingEvents - a.dispensingEvents)
    .slice(0, 15);

  const overallTrend = Array.from(globalPeriodTrends.values()).sort((a, b) => a.period.localeCompare(b.period));

  return {
    disclaimer:
      "Pharmacy dispensing analytics only — reflects prescriptions dispensed at this pharmacy, not a doctor's full clinical patient load.",
    summary: {
      totalPrescribers: all.length,
      verifiedCount: verifiedPrescribers.length,
      unverifiedCount: unverifiedPrescribers.length,
      unknownCount: unknownPrescribers.length,
      totalDispensingEvents: sales.length,
      totalDispensedValuePaise,
      avgDispensingValuePaise: sales.length > 0 ? Math.round(totalDispensedValuePaise / sales.length) : 0,
      overallUniquePatients,
      overallRepeatPatients,
      overallRepeatRatePercent,
      totalScheduleH1Events,
      totalControlledEvents,
    },
    overallTrend,
    topPrescribedMedicines,
    verifiedPrescribers,
    unverifiedPrescribers,
    unknownPrescribers,
  };
}