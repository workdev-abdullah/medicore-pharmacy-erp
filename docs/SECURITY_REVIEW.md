# MEDICORE — Security Review (Milestone A)

## Implemented Controls
1. **Access Token & Org Identity Matching:** `authenticate.ts` verifies JWT signature, `tokenType === 'access'`, `authVersion`, active user status, and strict `String(user.organizationId) === payload.orgId`.
2. **Strict Tenant & Branch Isolation:** `requireBranchAccess` queries `BranchModel` for `{ _id: branchId, organizationId: req.auth.organizationId, isActive: true }` for all users including `isOrgOwner`.
3. **Double-Submit CSRF Protection for Web:** Web logins/refreshes issue both an `HttpOnly, SameSite=Strict` refresh cookie and a `medicore_csrf_token` cookie; `/auth/refresh` and `/auth/logout` verify `X-CSRF-Token` via `crypto.timingSafeEqual` (Android native clients use `X-Client-Platform: android` + `X-Refresh-Token`).
4. **Atomic Refresh Token Rotation:** `rotateRefreshTokenAtomic` uses atomic `findOneAndUpdate` to prevent concurrent refresh race conditions and revokes the full token family on reuse detection.
5. **Sensitive Log Redaction:** Pino logger redacts `Authorization`, `Cookie`, `X-Refresh-Token`, passwords, and tokens.
6. **Safe Frontend Refresh Interceptor:** `apps/web/src/services/api.ts` deduplicates 401 refresh calls, prevents infinite retry loops, and NEVER auto-retries non-idempotent financial/stock mutations without a stable `Idempotency-Key`.
7. **Audit Logging:** Append-only `AuditLogModel` added for sensitive administrative/financial actions.

## Pending Security & Compliance Items
- Legal review of DPDP Act privacy notice, prescription health-data retention, and Indian GST regulatory filings by qualified Indian legal/CA professionals before production launch.
- Full ESLint security ruleset and penetration testing (planned for later milestones).
