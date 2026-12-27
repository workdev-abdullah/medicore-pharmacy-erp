import mongoose from 'mongoose';
import { SaleModel } from '../sales/sale.models.js';

/**
 * Pharmacy Dispensing Analytics by Doctor (Part 3 Section 8):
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
    .select('branchId createdAt prescriptionSnapshot items')
    .lean();

  interface DoctorBucket {
    prescriberKey: string;
    prescriberId?: string;
    prescriberName: string;
    prescriberRegNo?: string;
    verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN';
    dispensingEventCount: number;
    patientEventCounts: Map<string, number>;
    medicineCounts: Map<string, number>;
    branchCounts: Map<string, number>;
    periodTrends: Map<string, number>;
  }

  const buckets = new Map<string, DoctorBucket>();

  const toPeriodKey = (d: Date) => {
    const dt = new Date(d);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    if (params.granularity === 'yearly') return `${y}`;
    if (params.granularity === 'quarterly') return `${y}-Q${Math.ceil(m / 3)}`;
    return `${y}-${String(m).padStart(2, '0')}`;
  };

  for (const sale of sales) {
    const snap = sale.prescriptionSnapshot;
    const verificationStatus: 'VERIFIED' | 'UNVERIFIED' | 'UNKNOWN' =
      snap?.prescriberVerificationStatus ?? 'UNKNOWN';
    const prescriberIdStr = snap?.prescriberId ? String(snap.prescriberId) : undefined;
    const prescriberName = snap?.prescriberName || 'Unknown Prescriber';
    const key = prescriberIdStr ? `ID:${prescriberIdStr}` : `UNK:${prescriberName.toLowerCase()}`;

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        prescriberKey: key,
        prescriberId: prescriberIdStr,
        prescriberName,
        prescriberRegNo: snap?.prescriberRegNo,
        verificationStatus,
        dispensingEventCount: 0,
        patientEventCounts: new Map(),
        medicineCounts: new Map(),
        branchCounts: new Map(),
        periodTrends: new Map(),
      };
      buckets.set(key, bucket);
    }

    // One sale = ONE dispensing event (multiple lines/batch slices do NOT inflate visits!)
    bucket.dispensingEventCount += 1;

    if (snap?.patientId) {
      const pid = String(snap.patientId);
      bucket.patientEventCounts.set(pid, (bucket.patientEventCounts.get(pid) ?? 0) + 1);
    }

    const branchKey = String(sale.branchId);
    bucket.branchCounts.set(branchKey, (bucket.branchCounts.get(branchKey) ?? 0) + 1);

    const pKey = toPeriodKey((sale as any).createdAt ?? new Date());
    bucket.periodTrends.set(pKey, (bucket.periodTrends.get(pKey) ?? 0) + 1);

    // Count distinct medicines dispensed per event (deduplicating batch slices of same product within one sale)
    const distinctMedsInSale = new Set<string>();
    for (const item of sale.items) {
      distinctMedsInSale.add(item.productName);
    }
    for (const medName of distinctMedsInSale) {
      bucket.medicineCounts.set(medName, (bucket.medicineCounts.get(medName) ?? 0) + 1);
    }
  }

  const formatBucket = (b: DoctorBucket) => {
    const uniquePatientCount = b.patientEventCounts.size;
    let repeatPatientCount = 0;
    for (const count of b.patientEventCounts.values()) {
      if (count >= 2) repeatPatientCount += 1;
    }

    const topMedicines = Array.from(b.medicineCounts.entries())
      .map(([medicineName, dispensingEvents]) => ({ medicineName, dispensingEvents }))
      .sort((a, b) => b.dispensingEvents - a.dispensingEvents)
      .slice(0, 10);

    return {
      prescriberId: b.prescriberId,
      prescriberName: b.prescriberName,
      prescriberRegNo: b.prescriberRegNo,
      verificationStatus: b.verificationStatus,
      dispensingEventCount: b.dispensingEventCount,
      uniquePatientCount,
      repeatPatientCount,
      topMedicines,
      branchBreakdown: Object.fromEntries(b.branchCounts.entries()),
      trends: Object.fromEntries(Array.from(b.periodTrends.entries()).sort()),
    };
  };

  const all = Array.from(buckets.values()).map(formatBucket);
  return {
    disclaimer: 'Pharmacy dispensing analytics only — reflects prescriptions dispensed at this pharmacy, not a doctor’s full clinical patient load.',
    verifiedPrescribers: all.filter((d) => d.verificationStatus === 'VERIFIED'),
    unverifiedPrescribers: all.filter((d) => d.verificationStatus === 'UNVERIFIED'),
    unknownPrescribers: all.filter((d) => d.verificationStatus === 'UNKNOWN'),
  };
}
