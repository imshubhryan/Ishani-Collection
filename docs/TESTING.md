# Testing & Verification

## Backend Test Suites (`Backend/src/tests/*.test.ts`)

Run via Node's native test runner + `tsx`:

```powershell
cd Backend
npm test                    # Runs: tsx --test src/tests/*.test.ts
npm run typecheck           # Runs: tsc --noEmit
```

| Test File | Scope |
| --- | --- |
| `account.test.ts` | Customer profile, phone/PIN validation, max 10 addresses, order ownership, cancel restrictions, password change session revocation, account anonymization |
| `adminAccount.test.ts` | `/api/admin/account` RBAC, name-only update, wrong-password lockout (5 attempts → `423`), identical-password rejection, password change token revocation & audit log |
| `coupon.service.test.ts` | Pure unit tests for `evaluateCouponRules` (percent/flat, caps, schedule, global & per-user limits, min order) |
| `notification.test.ts` | Socket.IO auth & room isolation, Redis vs single-instance health, `eventId` deduplication, `?since` sync, REST RBAC |
| `payment.test.ts` | COD & Razorpay checkout, signature verification, retry flow, webhook signature & `WebhookEvent` deduplication |
| `phase1_2_fixes.test.ts` | Refund concurrency lock, partial/out-of-order refunds, atomic coupon limits & rollback, `?since`/`unreadOnly`, refund-adjusted dashboard revenue, product duplication images, 9 payment status filters, customer >50 order totals, security/CSV/sanitization regressions |
| `phase6.security.test.ts` | Admin RBAC, CORS, `ALLOWED_ORDER_TRANSITIONS`, stock restoration on cancel, refund validation, no `passwordHash` leakage |
| `registerRetry.test.ts` | Unverified non-Google retry on `/api/auth/register`, verified/Google `409 EMAIL_EXISTS`, unverified `/login` `401` vs `403 EMAIL_NOT_VERIFIED` |

## Frontend Verification Commands

```powershell
cd Frontend
npx oxlint src              # Static lint (107 files, 116 rules)
npm run typecheck           # TypeScript project check (tsc -b)
npm run build               # Production bundle (tsc -b && vite build)
```

## Latest Observed Results

- **Frontend `npx oxlint src`**: Passed with **0 errors** (44 warnings across 107 files).
- **Frontend `npm run typecheck`**: Passed (`tsc -b`, exit code `0`).
- **Frontend `npm run build`**: Passed (`✓ 164 modules transformed`, built in `3.52s`).
- **Backend `npm run typecheck`**: Passed (`tsc --noEmit`, exit code `0`).
- **Backend `npx tsx --test src/tests/adminAccount.test.ts`**: `1` passed, `4` failed (pre-existing `403` responses on authenticated `/api/admin/account` cases).
