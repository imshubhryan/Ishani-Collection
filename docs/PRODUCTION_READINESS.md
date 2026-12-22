# Production Readiness

## Implemented Safeguards

- **Transport & App Hardening**: `trust proxy` (`1`), `helmet` security headers, origin-locked CORS (`CLIENT_URL` with credentials), 16 KB JSON body limit (256 KB raw webhook limit), timing-safe CSRF token validation, and tiered rate limiters (`20 / 15m` strict auth, `120 / 15m` account/auth, `300 / 15m` admin).
- **Auth & Session Security**: HttpOnly JWT + rotating SHA-256 refresh tokens with reuse detection, password-change `lastPasswordChangedAt` cutoff on HTTP and Socket.IO, 5-attempt / 15-minute account lockout, and hourly cleanup of >24h unverified non-Google users.
- **Payment & Inventory Integrity**: Server-side price/total computation, MongoDB transactions for atomic stock decrement and coupon `usageLimit` enforcement, Razorpay HMAC signature + payment-fetch verification, `WebhookEvent` deduplication, atomic `refundInProgress` lock, and restock/coupon rollback on cancel or gateway init failure.
- **Media & Export Safety**: Strict Cloudinary `destroy` before DB removal for banners and profile pictures, `escapeCsv` formula-injection neutralization (including leading whitespace), and HTML/URL sanitization in CMS pages.

## Required Production Environment Variables

- `NODE_ENV=production`
- `MONGO_URI` (MongoDB replica set required for `session.withTransaction`)
- `JWT_SECRET` (32+ random characters)
- `CLIENT_URL` (exact HTTPS storefront origin)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` (required in production; `mailer.service.ts` throws if missing)
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (live keys + webhook secret)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `GOOGLE_CLIENT_ID` (if Google Sign-In is enabled)
- `REDIS_URL` (recommended for multi-instance Socket.IO; single-instance fallback is built in)

## Current Known Gaps & Pre-Launch Checks

1. **Storefront Product Catalog**: `HomePage`, `ShopPage`, `ProductDetailPage`, `SearchPage`, and `WishlistPage` currently read static `FABRIC_CATALOG` data (`Frontend/src/features/products/data/catalog.ts`) rather than fetching live products from a public `/api/public/products` endpoint.
2. **Backend `adminAccount.test.ts` Investigation**: Resolve the 4 failing `403` assertions in `Backend/src/tests/adminAccount.test.ts` and run the full `Backend` `npm test` suite against a MongoDB replica set + Razorpay test keys.
3. **Interactive Browser QA**: Perform a final live-browser pass across mobile/desktop viewports for checkout/Razorpay, admin profile photo upload/removal with Cloudinary, and real-time notification toast timing.
