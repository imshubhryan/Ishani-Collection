# Ishani Collection

Ishani Collection is a full-stack e-commerce platform for an Indian women's fashion and handloom textile storefront, built with React 19, TypeScript, Vite, Express 5, MongoDB, Redis, and Socket.IO.

---

## 1. Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8, Redux Toolkit, React Router 7, Remix Icon, Socket.IO Client |
| **Backend** | Node.js, Express 5, TypeScript, Zod, Helmet, `express-rate-limit`, `cookie-parser`, Multer |
| **Database & Cache** | MongoDB with Mongoose 9, Redis (`ioredis`) |
| **Real-Time** | Socket.IO 4 with `@socket.io/redis-adapter` |
| **Authentication** | HttpOnly JWT cookies (`jsonwebtoken`), `bcryptjs`, `google-auth-library` (Google OAuth), OTP email verification, CSRF double-submit cookies |
| **Media** | Cloudinary (`cloudinary`) |
| **Payments** | Razorpay (`razorpay`) + Cash on Delivery (COD) |
| **Shipping & Logistics** | Shiprocket API (serviceability, forward shipments, AWB, labels, manifests, tracking, reverse pickups) + India Post / Shiprocket Indian PIN lookup |
| **Transactional Email** | Resend (`resend`) with MongoDB `EmailDispatchLog` idempotency |
| **Testing & Quality** | Node native test runner (`tsx --test`), Playwright (`@playwright/test`), `oxlint`, `tsc` |

---

## 2. Features

### Customer Storefront
- **Browse, Search & Discovery:** Homepage hero and strip banners, curated collections, categories, debounced search, shop filtering (category, collection, price range, sort), and active Sale Edit campaigns.
- **Product Details & Variants:** Multi-colourway variants, gallery images, per-metre and per-piece unit pricing (`minOrderQty`, `orderStep`), live stock visibility, and automatic sale pricing.
- **Wishlist & Shopping Bag:** Persistent wishlist and cart with Redux Toolkit + backend sync for authenticated users, metre/piece quantity steppers, and automatic cart price revalidation.
- **Checkout & Payments:** Indian PIN code auto-detection (City, State, District, Post Office locality selection), Shiprocket pincode serviceability, Razorpay prepaid checkout, and COD with server-computed shipping (`₹79` flat, free at `>= ₹2,500`) and 3% COD surcharge.
- **Orders, Tracking & Returns:** Dedicated `/account/orders` and `/account/orders/:orderId` tracking timeline, Shiprocket status sync, and customer Return & Exchange request submission with image uploads.
- **Account & Notifications:** Email/OTP verification, Google Sign-In, Legal Consent modal (Terms & Privacy), saved addresses, session management, real-time notification bell, and `/notifications` center.

### Admin Panel
- **Dashboard & Analytics:** Store KPIs, low-stock alerts, and audit logs.
- **Catalogue & Inventory:** Product create/edit/archive/restore/duplicate/bulk-visibility, category and collection management, and variant stock updates.
- **Orders & Fulfilment:** Order status transitions, Razorpay/COD refund workflows with confirmation dialogs, and Shiprocket shipment creation, AWB assignment, label/manifest generation, and tracking sync.
- **Return & Exchange Administration:** Review, approve/reject, QC inspection, reverse pickup booking, exchange shipment creation, and refund processing.
- **Marketing, CMS & Settings:** Hero/strip banners, announcement strip, sale campaigns, coupons, CMS pages (About, Policies, Terms, Contact), FAQs, and store/shipping/GST settings.

### Security & Infrastructure
- **JWT Authentication & Redis Blacklisting:** Every access token carries a unique `jti` (`crypto.randomUUID()`). Logout blacklists `auth:revoked:<jti>` in Redis with TTL equal to remaining token lifetime (`exp`); `logout-all` writes `auth:user-revoked:<userId>` in Redis. Revocation checks fail closed (`503 AUTH_SERVICE_UNAVAILABLE`) when Redis is unreachable.
- **Refresh-Token Rotation & Reuse Detection:** Hashed (`sha256`) refresh tokens stored in MongoDB rotate on `/api/auth/refresh` and revoke all user sessions on reuse detection.
- **Password Change & Deactivation Guards:** `lastPasswordChangedAt` and `isActive` are checked on every `requireAuth` request and Socket.IO handshake.
- **Socket.IO Session Disconnection:** Authenticated sockets join `session:<userId>` and disconnect across all backend instances on logout / `logout-all` via the Redis Pub/Sub adapter.
- **Real-Time Storefront Sync:** Admin catalogue, banner, CMS, settings, and sale mutations emit public-safe `storefront:invalidate` events (`{ scope, timestamp }`) without exposing unpublished products or private inventory data; guest tabs also expire `cachedSettings` and unfiltered `cachedProducts` after 45s (15s for banners).
- **Email Reliability:** Resend integration with transient retry, deterministic `idempotencyKey`, and persistent MongoDB `EmailDispatchLog` single-winner leasing.

---

## 3. Architecture

### Backend Layered Flow
```text
Route → Controller → Service → DAO → Model
```

- **Routes (`Backend/src/routes/`)**: Mount endpoints, rate limiters, `requireAuth`, `requireRole`, and Zod request validators.
- **Controllers (`Backend/src/controllers/`)**: Parse HTTP requests/cookies, invoke services, set/clear cookies, and format JSON responses.
- **Services (`Backend/src/services/`)**: Enforce business rules, transactions, Razorpay/Shiprocket/Resend/Cloudinary calls, audit logs, and Socket.IO emissions.
- **DAOs (`Backend/src/dao/`)**: Encapsulate Mongoose queries and atomic updates.
- **Models (`Backend/src/models/`)**: Define Mongoose schemas, indexes, and TTL policies.

```mermaid
flowchart LR
  Browser["React SPA (Vite / Browser)"] -->|"/api/* (HttpOnly Cookies + X-CSRF-Token)"| Express["Express 5 API"]
  Browser <-->|"Socket.IO (WS + Polling)"| SocketIO["Socket.IO Server"]
  Express --> Services["Services (Auth, Checkout, Catalogue, Shiprocket)"]
  Services --> MongoDB[("MongoDB (Mongoose)")]
  Services --> Redis[("Redis (Blacklist + Pub/Sub)")]
  SocketIO <-->|"Redis Adapter"| Redis
  Services --> External["Razorpay / Shiprocket / Resend / Cloudinary"]
```

---

## 4. Repository Structure

```text
.
├── Backend/
│   ├── server.ts                  # HTTP + Socket.IO server entry & graceful shutdown
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── src/
│       ├── app.ts                 # Express app, Helmet, CORS, CSRF, webhooks, routers
│       ├── config/                # env.ts (Zod), db.ts (Mongoose), redis.ts (ioredis)
│       ├── controllers/           # Auth, Account, Admin, Public, Payment, ReturnExchange
│       ├── dao/                   # Data access objects
│       ├── middlewares/           # auth, csrf, errorHandler, rateLimiter, upload, validate
│       ├── models/                # Mongoose schemas
│       ├── realtime/              # socket.ts (auth, rooms, notifications, storefront sync)
│       ├── routes/                # auth, account, admin, public, health, returnExchange
│       ├── scripts/               # Seed & setup utilities
│       ├── services/              # Core domain & integration services
│       ├── tests/                 # Node tsx unit & integration test suites
│       ├── types/
│       ├── utils/
│       └── validators/            # Zod schemas
├── Frontend/
│   ├── index.html
│   ├── package.json
│   ├── playwright.config.ts
│   ├── tsconfig.json
│   ├── vite.config.ts             # Dev proxy for /api and /socket.io
│   ├── .env.example
│   ├── public/                    # Favicons, robots.txt, sitemap.xml, webmanifest, static images
│   ├── e2e/                       # Playwright desktop & mobile test specs
│   └── src/
│       ├── app/                   # App.tsx, HomePage.tsx, StoreInfoPage.tsx, router, store
│       ├── assets/                # Brand & fabric WebP images
│       ├── features/              # account, admin, auth, cart, notifications, orders,
│       │                          # payments, products, returnExchange, shared, store
│       └── styles/                # tokens.css (Plum × Dusty Rose × Pearl)
├── design-system/                 # Design system documentation
└── docs/                          # Architecture, API, security, and audit documentation
```

---

## 5. Prerequisites

- **Node.js:** v20+ recommended (verified on Node.js v24.12.0; `Backend/src/config/env.ts` uses Node's built-in `process.loadEnvFile()`).
- **npm:** Included with Node.js.
- **MongoDB:** MongoDB Atlas or local MongoDB instance.
- **Redis:** Redis instance (required at runtime for JWT access-token blacklisting and multi-instance Socket.IO Pub/Sub).
- **External Service Accounts:** Cloudinary, Razorpay, Shiprocket, Resend, and Google OAuth Client ID (for Google Sign-In).

---

## 6. Installation and Local Development

```bash
# 1. Clone the repository
git clone <repository-url>
cd "Ishani Collection"

# 2. Install Backend and Frontend dependencies
npm --prefix Backend install
npm --prefix Frontend install

# 3. Configure environment files (never commit .env files)
cp Backend/.env.example Backend/.env
cp Frontend/.env.example Frontend/.env
```

Fill in the required variables in `Backend/.env` and `Frontend/.env`, then run:

```bash
# Start Backend development server (port 5000 by default)
npm --prefix Backend run dev

# Start Frontend development server (port 5173, proxies /api and /socket.io to localhost:5000)
npm --prefix Frontend run dev
```

### Additional Scripts

```bash
# TypeScript checks
npm --prefix Backend run typecheck
npm --prefix Frontend run typecheck

# Frontend lint & production build
npm --prefix Frontend run lint
npm --prefix Frontend run build

# Backend production build & start
npm --prefix Backend run build
npm --prefix Backend run start

# Database seed scripts (run against development/test DB only)
npm --prefix Backend run seed:catalogue
npm --prefix Backend run seed:orders
```

---

## 7. Environment Variables

### Backend (`Backend/.env`)

Defined and validated in `Backend/src/config/env.ts`:

| Variable | Purpose | Required | Example / Default |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Runtime mode (`development` \| `test` \| `production`) | Optional | `development` |
| `PORT` | HTTP server listening port | Optional | `5000` |
| `MONGO_URI` | MongoDB connection string | **Required** | `mongodb+srv://<user>:<pass>@<cluster>/IshaniCollection` |
| `JWT_SECRET` | HMAC secret for signing JWTs (min 32 chars) | **Required** | `replace_with_a_long_random_secret_at_least_32_chars` |
| `ACCESS_TOKEN_EXPIRES_IN` | Access token TTL | Optional | `15m` |
| `REFRESH_TOKEN_EXPIRES_DAYS` | Refresh token TTL in days (`1–90`) | Optional | `7` |
| `CLIENT_URL` | Allowed CORS origin & email CTA base URL | **Required (prod)** | `https://ishanicollection.com` (default `http://localhost:5173`) |
| `COOKIE_SAME_SITE` | Cookie policy (`lax` \| `strict` \| `none`) | Optional | `lax` (`none` enforces `Secure=true`) |
| `REDIS_URL` | Redis connection URL for JWT blacklist & Socket.IO adapter | **Required (auth)** | `rediss://default:<token>@<host>:<port>` |
| `SOCKET_IO_ENABLED` | Enable/disable Socket.IO server | Optional | `true` |
| `GOOGLE_CLIENT_ID` | Google OAuth 2.0 Web Client ID | Optional | `<google-client-id>.apps.googleusercontent.com` |
| `RESEND_API_KEY` | Resend transactional email API key | Required for emails | `re_xxxxxxxxx` |
| `EMAIL_FROM` | Primary sender header for Resend emails | Recommended | `Ishani Collection <support@ishanicollection.com>` |
| `MAIL_FROM` | Fallback sender & Shiprocket email fallback | Optional | `support@ishanicollection.com` |
| `ADMIN_EMAIL` | Recipient for admin alerts (falls back to `Settings.supportEmail`) | Recommended | `support@ishanicollection.com` |
| `ADMIN_NEW_CUSTOMER_EMAIL_ENABLED` | Toggle new-customer admin alert emails | Optional | `true` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name | Required for uploads | `<cloud-name>` |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Required for uploads | `<api-key>` |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Required for uploads | `<api-secret>` |
| `RAZORPAY_KEY_ID` | Razorpay API Key ID | Required for prepaid | `rzp_test_xxxxxxxxx` |
| `RAZORPAY_KEY_SECRET` | Razorpay API Key Secret | Required for prepaid | `<razorpay-secret>` |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay webhook HMAC secret | Required for webhooks | `<webhook-secret>` |
| `SHIPROCKET_API_BASE_URL` | Shiprocket API base URL | Optional | `https://apiv2.shiprocket.in/v1/external` |
| `SHIPROCKET_EMAIL` | Shiprocket API user email | Required for shipping | `<shiprocket-api-email>` |
| `SHIPROCKET_PASSWORD` | Shiprocket API user password | Required for shipping | `<shiprocket-api-password>` |
| `SHIPROCKET_PICKUP_LOCATION` | Registered Shiprocket pickup nickname | Optional | `warehouse` |
| `SHIPROCKET_PICKUP_PINCODE` | Pickup warehouse 6-digit pincode | Optional | `110045` |
| `SHIPROCKET_WEBHOOK_TOKEN` | Shiprocket `x-api-key` webhook token | Required for webhooks | `<webhook-token>` |

### Frontend (`Frontend/.env`)

> **Security Warning:** Vite embeds all `VITE_*` variables into browser JavaScript at build time. Never place secrets, API keys, or backend credentials in `Frontend/.env`.

| Variable | Purpose | Required | Example |
| :--- | :--- | :--- | :--- |
| `VITE_GOOGLE_CLIENT_ID` | Google Identity Services client ID | Optional | `<google-client-id>.apps.googleusercontent.com` |
| `VITE_API_BASE_URL` | Optional API origin override (uses relative `/api` if unset) | Optional | `https://api.ishanicollection.com` |
| `VITE_SOCKET_URL` | Optional Socket.IO origin override (uses current origin if unset) | Optional | `https://api.ishanicollection.com` |

---

## 8. Production Deployment

1. **Build Frontend and Backend:**
   ```bash
   npm --prefix Frontend run build   # Outputs static bundle to Frontend/dist/
   npm --prefix Backend run build    # Compiles TypeScript to Backend/dist/
   ```
   - Frontend `VITE_*` variables must be set **at build time** before `vite build`.
   - Backend variables are read **at runtime** from host environment variables or `.env`.

2. **Serving Storefront + API:**
   - As currently implemented in `Backend/src/app.ts`, Express serves only `/api/*` and `/sitemap.xml` (it does **not** currently mount `express.static` or an SPA fallback route).
   - In production, either serve `Frontend/dist/` behind a reverse proxy / CDN (Nginx, Cloudflare, Vercel, etc.) that routes `/api/*` and `/socket.io/*` to the Node/Express server and serves `index.html` for SPA routes, **or** mount `express.static` and an SPA fallback (excluding `/api` and `/socket.io`) in `Backend/src/app.ts` if hosting everything from one Express process.

3. **Domain, HTTPS, Cookies & Socket.IO:**
   - Set `NODE_ENV=production` and `CLIENT_URL=https://ishanicollection.com`.
   - Use HTTPS end-to-end. Set `COOKIE_SAME_SITE=lax` for same-origin / reverse-proxied deployments, or `COOKIE_SAME_SITE=none` (which enforces `Secure=true`) for split-domain frontend/backend hosting.
   - Ensure WebSocket upgrades are enabled on `/socket.io/*` and `REDIS_URL` is configured if running multiple backend instances.
   - Configure production credentials for MongoDB, Redis, Cloudinary, Razorpay (plus webhook URL `/api/webhooks/razorpay`), Shiprocket (plus webhook URL `/api/webhooks/shiprocket`), and Resend (verified SPF/DKIM for `ishanicollection.com`), and set `Settings.supportEmail` in Admin Settings.

---

## 9. Testing and Quality Assurance

```bash
# Run full Backend test suite
npm --prefix Backend test

# Run targeted Backend suites sequentially
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/jwtBlacklist.test.ts
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/redisMultiInstanceSync.test.ts
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/notification.test.ts Backend/src/tests/orderNotification.test.ts
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/payment.test.ts Backend/src/tests/razorpayReliability.test.ts
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/adminToStorefrontE2E.test.ts
npx --prefix Backend tsx --test --test-concurrency=1 Backend/src/tests/emailNotificationAudit.test.ts

# Run Frontend unit tests
npx --prefix Backend tsx --test Frontend/src/features/shared/api/publicCache.test.ts Frontend/src/features/shared/utils/shipping.test.ts Frontend/src/features/shared/api/apiClient.test.ts

# Run Playwright E2E tests (desktop & mobile)
npm --prefix Frontend run test:e2e
```

---

## 10. Security Guidelines

- Never commit `.env` files, API keys, JWT secrets, or webhook tokens.
- Keep all payment, shipping, email, and storage secrets strictly in backend runtime configuration.
- Always run production traffic over HTTPS with strong `JWT_SECRET` (32+ random characters) and authenticated/TLS Redis (`rediss://`) and MongoDB connections.
- JWT access tokens (`15m`) are blacklisted in Redis on logout (`auth:revoked:<jti>`) and `logout-all` (`auth:user-revoked:<userId>`), and refresh tokens rotate on use with reuse detection.
- Never run destructive tests, live Razorpay payments, or live Shiprocket shipments against production customer data.

---

## 11. External Integrations

| Integration | Purpose | Configuration Required |
| :--- | :--- | :--- |
| **Razorpay** | Prepaid order creation, signature verification, refunds, and webhooks (`/api/webhooks/razorpay`) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| **Shiprocket** | Pincode serviceability, postcode fallback, forward/reverse shipments, AWB, labels, manifests, webhooks (`/api/webhooks/shiprocket`) | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_LOCATION`, `SHIPROCKET_PICKUP_PINCODE`, `SHIPROCKET_WEBHOOK_TOKEN` |
| **Resend** | Transactional customer and admin emails with retry and `EmailDispatchLog` idempotency | `RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_EMAIL` (and verified sender domain DNS) |
| **Cloudinary** | Product, banner, category, collection, return-image, and avatar media uploads & cleanup | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| **Google OAuth** | Google Sign-In (`google-auth-library` token verification) | `GOOGLE_CLIENT_ID`, `VITE_GOOGLE_CLIENT_ID` |

---

## 12. Troubleshooting

- **`503 AUTH_SERVICE_UNAVAILABLE` on protected routes:** `REDIS_URL` is missing or Redis is unreachable. Verify `REDIS_URL` and Redis network connectivity (revocation checks fail closed).
- **Socket.IO `connect_error` / CORS rejection:** Ensure `CLIENT_URL` in `Backend/.env` matches the exact browser origin (e.g., `http://localhost:5173` locally or `https://ishanicollection.com` in production).
- **Admin alerts not delivered:** Ensure `ADMIN_EMAIL` is set in `Backend/.env` or `Settings.supportEmail` is configured in Admin Settings.
- **Playwright `EADDRINUSE` / Vite lock error:** If a local Vite server is already running, Playwright reuses `http://localhost:5173` (`PLAYWRIGHT_BASE_URL` overrides this).

---

## 13. Contributing

1. Create a feature branch from `main`.
2. Keep changes scoped and preserve existing API contracts, authentication, and pricing/order invariants.
3. Run `npm --prefix Backend run typecheck`, `npm --prefix Frontend run typecheck`, `npm --prefix Frontend run build`, and relevant backend/Playwright tests before opening a pull request.
4. Never include `.env` files, credentials, or generated `qa-artifacts/` in commits.
