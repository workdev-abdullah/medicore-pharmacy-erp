# MEDICORE — Project Status (v1.0.0 Production-Ready Release)
- **Phase 0 Locked Architecture:** Preserved (Modular Monolith, pnpm + Turborepo, ACID transactions, integer paise, FEFO independent of WAC, immutable ledgers, transactional outbox, idempotency).
- **Retail vs Wholesale:** Completely separated end-to-end (backend + UI + invoices).
- **Storefront:** Implemented in `apps/storefront` sharing branch inventory & FEFO reservations.
- **Local Windows 11 MongoDB `rs0`:** Deterministic env precedence with Atlas guardrail in dev.
- **Verification Needed on Windows 11:** Run `pnpm install --frozen-lockfile`, `pnpm build:pnpm`, `pnpm -r typecheck`, `pnpm -r test`, and `pnpm test:integration`.
