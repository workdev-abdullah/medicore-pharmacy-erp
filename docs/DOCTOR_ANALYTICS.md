# MEDICORE — Doctor Dispensing Analytics Specification

Implemented in `apps/server/src/modules/analytics/doctorAnalytics.service.ts` (`GET /api/v1/analytics/doctors`):
- Counts ONLY `status === 'COMPLETED'` sales where `purchaseBasis === 'PRESCRIPTION_PROVIDED'`.
- Strictly excludes self-purchase sales and cancelled transactions.
- **One Completed Sale = One Dispensing Event** (multiple medicine lines or multi-batch slices within a single invoice never inflate patient visit counts).
- **Repeat Pharmacy Patient**: Same stable internal `patientId` having `>= 2` separate qualifying prescription dispensing events from the same prescriber.
- Separates `VERIFIED`, `UNVERIFIED`, and `UNKNOWN` prescribers. Aggregate reporting only; zero commission or referral-kickback tracking.
