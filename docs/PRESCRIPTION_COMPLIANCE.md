# MEDICORE — Prescription Compliance & CDSCO 2026 Regulatory Rules

- **Drugs Rules, 1945 (Rule 65)**: Atomic branch-wise sequential `PrescriptionRegister`, separate `ScheduleH1Register` (3-year retention), and `ScheduleXRegister` (2-year duplicate prescription copy retention + branch Schedule X licence verification).
- **2026 CDSCO Gazette Effective-Date Logic (`modules/regulatory/regulatory.service.ts`)**:
  - `G.S.R. 377(E)` (13 May 2026): Pregabalin -> Schedule H1 (effective `2026-11-09` after 180-day commencement).
  - `G.S.R. 607(E)` (8 July 2026): Oral formulations >12% alcohol v/v in >30 ml -> Schedule H1 (effective `2027-01-08` after 6-month commencement).
  - `G.S.R. 506(E)` (22 June 2026): Future Schedule H2 QR/traceability categories commencing `2027-07-01` and `2028-07-01` (antimicrobials) — explicitly distinct from prescription-only status.
  - `G.S.R. 791(E)` (8 September 2026): Draft CCTV proposal — explicitly flagged `status: DRAFT` and NEVER enforced until finalized Gazette commencement.
- **Disclaimer**: Software implements configurable recordkeeping foundations; licensees must obtain independent validation from their State Licensing Authority and qualified legal/CA professionals regarding physical/carbon-copy memo and regulatory compliance.
