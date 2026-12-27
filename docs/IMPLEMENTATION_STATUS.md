# MEDICORE — Implementation Status (Milestone A + A2)

| Area | Status | Primary Files |
| :--- | :--- | :--- |
| Part 7 (All 22 Critical Repairs) | Implemented | `sales.service.ts`, `finance.service.ts`, `inventory.service.ts`, `immutability.ts`, `outbox.worker.ts`, `outbox.handlers.ts`, `scheduled.worker.ts` |
| Locked 2-Field Retail Counter (`Customer Name*`, `Mobile Number*`) + Non-Unique Shared Family Mobile | Implemented | `customer.model.ts`, `customer.queries.ts`, `sales.service.ts`, `PosPage.tsx` |
| Purchase Basis (`PRESCRIPTION_PROVIDED` vs `SELF_PURCHASE_NO_PRESCRIPTION`) & Self-Purchase Blocking for Rx Drugs | Implemented | `sales.service.ts`, `regulatory.service.ts`, `PosPage.tsx` |
| Minimal Patient, Doctor/Prescriber, Registered Pharmacist Masters | Implemented | `modules/compliance/patient.model.ts`, `prescriber.model.ts`, `pharmacist.model.ts` |
| Private Prescription Storage, OCR Candidate Pre-fill & Pharmacist Review + Anti-Impersonation | Implemented | `modules/compliance/ocr.service.ts`, `prescription.model.ts`, `compliance.service.ts`, `compliance.routes.ts` |
| Statutory Registers (Drugs Rules Rule 65, Schedule H1 3-Year, Schedule X 2-Year Duplicate) | Implemented | `modules/compliance/registers.model.ts`, `compliance.service.ts`, `CompliancePage.tsx` |
| Versioned CDSCO 2026 Regulatory Rules (G.S.R. 377(E), 607(E), 506(E) H2 QR, 791(E) Draft) | Implemented | `modules/regulatory/regulatoryRule.model.ts`, `regulatory.service.ts`, `regulatory.routes.ts` |
| Final Invoice & Cash Memo (A4, 80mm Thermal, 58mm Thermal Multi-line Wrap) | Implemented | `sale.models.ts`, `apps/web/src/modules/pos/InvoicePrintModal.tsx`, `index.css` |
| Doctor Dispensing & Repeat-Patient Analytics | Implemented | `modules/analytics/doctorAnalytics.service.ts`, `analytics.routes.ts`, `DoctorAnalyticsPage.tsx` |
| Automated Unit & `MongoMemoryReplSet` Integration Tests | Written (**NOT RUN in sandbox**) | `packages/shared-utils/src/__tests__/utils.test.ts`, `apps/server/src/__tests__/integration.test.ts` |
