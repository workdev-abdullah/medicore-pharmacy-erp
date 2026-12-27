# MEDICORE — Codebase Audit Report (R1)

## Audit Scope
Full inspection of `MEDICORE_MVP_R1_Complete.zip` (81 files) across `packages/shared-types`, `packages/shared-utils`, `packages/shared-validation`, `apps/server`, and `apps/web`.

## Critical Findings (P0)
1. **No MongoDB ACID Transactions (`sales.routes.ts`, `purchases.routes.ts`, `inventory.routes.ts`, `finance.routes.ts`)**: Multi-document mutations (stock deduction, invoice counter, sale creation, payment, customer balance) executed sequentially without a `ClientSession`. A mid-flight error left partial stock deductions and orphaned counters.
2. **No Idempotency or Transactional Outbox**: Retried `POST /sales` or `POST /purchases` requests created duplicate invoices, payments, and stock deductions.
3. **Cross-Tenant Branch Authorization Bypass (`apps/server/src/middlewares/authenticate.ts`)**: `requireBranchAccess` trusted `X-Branch-Id` for `isOrgOwner` without verifying that the branch belonged to `req.auth.organizationId` or was active.
4. **POS Batch Selection Mismatch & Overselling (`PosPage.tsx`, `sales.routes.ts`)**: `PosPage.tsx` keyed cart items by `productId` and omitted `batchId` in checkout; backend performed unprotected read-modify-write (`batch.qtyOnHand -= qty; batch.save()`) and ignored `qtyReserved`.
5. **Invoice Number Format & Scope (`sales.routes.ts`, `sale.models.ts`)**: Format was `{PREFIX}/{YY-YY}/{SEQ}` instead of approved `{BRANCH_CODE}/{FY}/{TYPE}/{SEQUENCE}`, used global unique `invoiceNumber` instead of `{ branchId, invoiceNumber }`, and ran outside a transaction.
6. **Opening Stock Missing Ledger Movements (`scripts/seed.ts`)**: Seed inserted `InventoryBatch` directly without `OPENING_STOCK` `InventoryMovement` records, breaking 5-state reconciliation.
7. **Refresh Token Rotation Race Condition (`auth.routes.ts`)**: Read-then-save revocation allowed two concurrent `/auth/refresh` requests to both succeed before `revokedAt` was persisted. Missing `requirePermission` on several read routes.

## Consistency & Config Findings (P1)
8. **Missing `PaymentAllocation` & Blind Cash Register Movements (`finance.models.ts`, `finance.routes.ts`)**: No append-only `PaymentAllocation` model; cash register close did not enforce `varianceReason` or track explicit `CashRegisterMovement` records.
9. **Batch Identity Index (`batch.model.ts`)**: Missing `manufacturerId` and `expiryDate` in the composite unique index `{ branchId, productId, manufacturerId, batchNumber, expiryDate }`.
10. **Indian Financial Year Timezone Bug (`shared-utils/src/date.ts`)**: Used `getUTCFullYear()` / `getUTCMonth()` instead of `Asia/Kolkata`, misclassifying April 1 00:00–05:29 IST.
11. **Windows 11 & Toolchain Issues**: `rm -rf dist` in `clean` scripts fails on Windows CMD/PowerShell; `@types/express: ^5.0.0` mismatched `express: ^4.21.2`; missing `turbo.json`, `docker-compose.yml` (rs0), and explicit index sync script.
