# Ishani Collection Documentation

Technical documentation for the **Ishani Collection** full-stack e-commerce platform (React 19 + TypeScript + Vite frontend; Node.js + Express 5 + TypeScript + MongoDB/Mongoose 9 backend).

## Documentation Index

| Document | Scope |
| --- | --- |
| [BACKEND_ARCHITECTURE.md](./BACKEND_ARCHITECTURE.md) | Layered architecture (`Route → Controller → Service → DAO → Model`), Express 5 middleware pipeline, env config, DB & Redis startup |
| [DATABASE_SCHEMA.md](./DATABASE_SCHEMA.md) | All 17 Mongoose models, fields, enums, defaults, unique/compound/TTL/text indexes |
| [API_REFERENCE.md](./API_REFERENCE.md) | Complete REST API reference (`/api/health`, `/api/public`, `/api/auth`, `/api/account`, `/api/admin`, `/api/webhooks/razorpay`) |
| [ADMIN_PANEL.md](./ADMIN_PANEL.md) | Admin Panel routes (`/admin/*`), lazy bundle architecture (`AdminSection`), modules, and RBAC |
| [AUTHENTICATION_SECURITY.md](./AUTHENTICATION_SECURITY.md) | JWT access/refresh rotation, reuse detection, CSRF protection, OTP verification/retry, Google OAuth, lockout, rate limits |
| [BUSINESS_WORKFLOWS.md](./BUSINESS_WORKFLOWS.md) | End-to-end checkout, stock reservation/restoration, order lifecycle state machine, customer account & CSV export |
| [PAYMENTS_REFUNDS.md](./PAYMENTS_REFUNDS.md) | Razorpay Standard Checkout, server-side verification, idempotent webhooks (`WebhookEvent`), concurrent refund locking |
| [COUPONS.md](./COUPONS.md) | Coupon rules (`percent` / `flat`), atomic global `usageLimit`, `perUserLimit`, and rollback on cancel/init failure |
| [NOTIFICATIONS.md](./NOTIFICATIONS.md) | Persistent `Notification` store, `eventId` deduplication, Socket.IO rooms, Redis Pub/Sub adapter, reconnect sync |
| [CLOUDINARY_MEDIA.md](./CLOUDINARY_MEDIA.md) | Multer memory uploads, `ishani-collection/fabrics` & `ishani-collection/profile-pictures`, strict Cloudinary deletion |
| [ANALYTICS.md](./ANALYTICS.md) | Admin dashboard MongoDB aggregations, net revenue (refund-adjusted), UTC 7/30-day series, low-stock & top fabrics |
| [TESTING.md](./TESTING.md) | Backend `tsx --test` suites, frontend `oxlint` / `tsc -b` / `vite build`, and observed test status |
| [PRODUCTION_READINESS.md](./PRODUCTION_READINESS.md) | Environment requirements, security controls, known gaps, and deployment checklist |

## Existing Design & Feature Docs

- [design-system.md](./design-system.md) — Color, typography, and component tokens
- [design-research.md](./design-research.md) — Storefront UX & e-commerce conventions
- [razorpay-integration.md](./razorpay-integration.md) — Razorpay integration notes
- [realtime-notifications.md](./realtime-notifications.md) — Real-time notification notes
- [responsive-audit.md](./responsive-audit.md) — Responsive viewport audit
