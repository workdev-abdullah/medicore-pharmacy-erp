# MEDICORE — Final Codebase Audit (Post-Milestone A -> A2)

## Part 7 Critical Defects Audited & Resolved
1. **Client-side sale-price tampering**: `sales.service.ts` now derives authoritative prices server-side from the batch and rejects client `unitPricePaise` overrides unless the user holds `sales.price.override` (or `isOrgOwner`) AND supplies `priceOverrideReason`, logged in `AuditLogModel`.
2. **Server-controlled handover**: Handover transitions are controlled via `deliveryMode` + `POST /api/v1/sales/:saleId/handover` (`requirePermission('sales.handover')`), preventing unauthorized pre-handover cancellations.
3. **Real outbox handlers & no silent unhandled processing**: `shared/outbox.handlers.ts` registers idempotent domain handlers; `outbox.worker.ts` throws `PermanentOutboxError` (routing to `DEAD_LETTER`) for any unregistered event type.
4. **Immutable ledger enforcement & clean disposal linking**: `shared/immutability.ts` blocks mutations/deletes on `InventoryMovement`, `StockDisposal`, `Payment`, `PaymentAllocation`, `CashRegisterMovement`, and all 3 statutory registers. `disposeStock()` pre-generates `disposalId` prior to movement insert (zero post-insert `updateOne`).
5. **Cash register enforcement**: `recordPaymentAndAllocation` requires an `OPEN` `CashRegisterSession` for all `CASH` operations.
6. **Partial refund payable liability**: Added `RefundLiabilityModel` and transactional `POST /api/v1/finance/refund-liabilities/:liabilityId/settle`.
7. **Cumulative partial-return GST rounding & multi-line support**: Added `reverseGstTaxSnapshotCumulative` (zero rounding drift across 1+1+1 returns) and explicit `saleLineId` matching on `SaleReturn`.
8. **Multi-branch customer & supplier balances**: Added `CustomerBranchBalanceModel` and `SupplierBranchBalanceModel` keyed by `{ branchId, customerId/supplierId }`.
9. **Module boundary cleanup**: Added `org.queries.ts`, `catalog.queries.ts`, `customer.queries.ts`, `purchase.queries.ts`, and `sales.queries.ts` facades to eliminate invalid direct cross-module model imports.
10. **Scheduled expiry worker**: Added `shared/scheduled.worker.ts` with MongoDB `JobLockModel` distributed lease locking.
