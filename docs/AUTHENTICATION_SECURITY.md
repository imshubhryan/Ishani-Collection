# Authentication & Security

## Cookie-Based JWT & Refresh Token Rotation

Implemented across `token.service.ts`, `auth.service.ts`, `auth.controller.ts`, and `auth.middleware.ts`:

- **Access Token (`accessToken` cookie)**:
  - Signed JWT (`HS256`, `env.JWT_SECRET`), payload `{ sub: userId, role, iatMs: Date.now() }`.
  - Default TTL: `15m` (`ACCESS_TOKEN_EXPIRES_IN`).
  - Cookie flags: `httpOnly: true`, `sameSite: "lax"`, `secure: NODE_ENV === "production"`, `path: "/"`.
- **Refresh Token (`refreshToken` cookie)**:
  - 48 random bytes hex, stored in MongoDB `RefreshToken` as a SHA-256 `tokenHash` with `userAgent`, `ip`, `revokedAt`, and TTL-indexed `expiresAt` (`REFRESH_TOKEN_EXPIRES_DAYS`, default 7 days).
  - Cookie flags: `httpOnly: true`, `sameSite: "lax"`, `secure: NODE_ENV === "production"`, `path: "/api/auth"`.
- **Token Rotation & Reuse Detection (`authService.refresh`)**:
  - Every `POST /api/auth/refresh` revokes the presented token and issues a fresh access + refresh pair.
  - If an already-revoked token (`revokedAt !== null`) is replayed, **all** refresh tokens for that `userId` are revoked and `401 TOKEN_REUSE_DETECTED` is returned with cookies cleared.

## CSRF Protection (`Backend/src/middlewares/csrf.middleware.ts`)

- `csrfToken` cookie (32 random bytes hex, `httpOnly: false`, `sameSite: "lax"`, `path: "/"`).
- `ensureCsrfCookie` populates `csrfToken` on safe requests (`GET`, `HEAD`, `OPTIONS`) when session cookies exist, and `GET /api/auth/csrf-token` issues one on demand.
- `requireCsrf` enforces a timing-safe comparison between `req.cookies.csrfToken` and `req.get("x-csrf-token")` on unsafe methods whenever `accessToken` or `refreshToken` cookies are present (returning `403 CSRF_TOKEN_INVALID` on mismatch).
- Exempt paths (`PUBLIC_AUTH_EXEMPT_PATHS`): `/api/auth/login`, `/api/auth/register`, `/api/auth/verify-email`, `/api/auth/resend-otp`, `/api/auth/google`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/webhooks/razorpay`.

## Registration, OTP Verification & Unverified Retry

Implemented in `otp.service.ts` and `auth.service.ts`:

- **OTP Generation & Storage**: 6-digit code via `crypto.randomInt(0, 1_000_000)`, stored as HMAC-SHA256 (`${userId}:${purpose}:${otp}` keyed with `JWT_SECRET`) in `OtpToken` with a 10-minute TTL index (`expiresAt`).
- **Cooldown & Attempt Limits**: `OTP_COOLDOWN_MS = 60_000` (returns `429 OTP_COOLDOWN` when enforced) and `OTP_MAX_ATTEMPTS = 5` (marks `otpHash: "invalidated"` and returns `400 OTP_INVALIDATED` after 5 wrong attempts).
- **Unverified Retry Flow (`POST /api/auth/register`)**:
  - If an email belongs to an unverified user (`emailVerified: false`) without `googleId`, registration updates the user's `name` and bcrypt `passwordHash` (cost 12) and sends a fresh `verify_email` OTP (enforcing the 60s cooldown) without creating a duplicate user.
  - Verified users and Google users receive a generic `409 EMAIL_EXISTS` error without leaking account type.
- **24-Hour Unverified Account Cleanup (`Backend/server.ts`, `user.dao.ts`)**: Runs at startup and hourly (`CLEANUP_INTERVAL_MS = 1h`), deleting unverified non-Google `role: "user"` accounts older than 24 hours (`UNVERIFIED_CLEANUP_AGE_MS`) and their `OtpToken` documents.

## Google OAuth (`POST /api/auth/google`)

Uses `google-auth-library` `OAuth2Client(env.GOOGLE_CLIENT_ID)`. Requires verified Google email (`payload.email_verified === true`). Links `googleId` to an existing active email account or creates a new verified customer account (emitting `notifyCustomerRegistered`).

## Password Change Session Invalidation & Lockout

- **Session Invalidation**: Every password reset/change (`resetPassword`, `accountService.changePassword`, `adminAccountService.changePassword`) updates `lastPasswordChangedAt`, revokes all `RefreshToken` rows, and causes `requireAuth` (`auth.middleware.ts`) and `authenticateSocket` (`realtime/socket.ts`) to reject any JWT issued before `lastPasswordChangedAt` (`401`).
- **Admin Endpoint Separation**: `/api/auth/change-password` rejects admins with `403 USE_ADMIN_ACCOUNT_ENDPOINT`; admins must use `POST /api/admin/account/change-password`.
- **Account Lockout**: `MAX_FAILED_LOGIN_ATTEMPTS = 5` and `LOCK_DURATION_MS = 15 * 60 * 1000` (15 minutes) apply to both `/api/auth/login` and `/api/admin/account/change-password`, returning `423 ACCOUNT_LOCKED`. Expired lockouts reset `failedLoginAttempts` on the next attempt or successful login.

## Rate Limiting (`Backend/src/middlewares/rateLimiter.ts`)

All limiters use a 15-minute window:
- `createStrictAuthLimiter()`: **20 requests / 15 min** (per-route instance on register, verify-email, resend-otp, login, forgot-password, checkout, razorpay retry, session/account mutations, admin password change).
- `generalAuthLimiter`: **120 requests / 15 min** (`/api/auth` general routes & `/api/account` router).
- `adminRateLimiter`: **300 requests / 15 min** (`/api/admin` router).
