# Backend Architecture

The Ishani Collection backend (`Backend/`) is a TypeScript Node.js service built on **Express 5**, **Mongoose 9**, **Socket.IO**, **ioredis**, **Razorpay**, **Cloudinary**, and **Nodemailer**.

## Directory Structure

```text
Backend/
├── server.ts                  # HTTP server, DB/Redis/Socket.IO bootstrap, 1h unverified-user cleanup
└── src/
    ├── app.ts                 # Express app factory, security headers, CORS, raw webhook, CSRF, routers
    ├── config/
    │   ├── env.ts             # Zod-validated .env loader
    │   ├── db.ts              # Mongoose connection helper
    │   └── redis.ts           # Optional ioredis pub/sub clients for Socket.IO adapter
    ├── controllers/           # HTTP request/response adapters
    ├── dao/                   # Mongoose data access & raw Mongo aggregations
    ├── middlewares/           # auth, csrf, errorHandler, rateLimiter, upload, validate
    ├── models/                # 17 Mongoose schemas & indexes
    ├── realtime/              # Socket.IO server, JWT handshake auth, room emitters
    ├── routes/                # Express routers (health, public, auth, account, admin)
    ├── services/              # Business logic, transactions, gateways, mail, audit
    ├── types/                 # AppError & Express/auth types
    ├── utils/                 # Content sanitization helpers
    └── validators/            # Zod request body & query schemas
```

## Request Lifecycle (`Route → Controller → Service → DAO → Model`)

1. **Routes (`Backend/src/routes/*.routes.ts`)**: Attach rate limiters, `requireAuth`, `requireRole("admin")`, Multer upload middleware, and Zod `validateBody` / `validateQuery`.
2. **Controllers (`Backend/src/controllers/*.controller.ts`)**: Extract validated `req.body`, `res.locals.validatedQuery`, `req.params`, and `req.user`; delegate to services and return JSON responses.
3. **Services (`Backend/src/services/*.service.ts`)**: Enforce business rules, run MongoDB transactions (`session.withTransaction`), coordinate external gateways (Razorpay, Cloudinary, Nodemailer, Google OAuth), and trigger audit logs & notifications.
4. **DAOs (`Backend/src/dao/*.dao.ts`)**: Encapsulate Mongoose queries and MongoDB aggregation pipelines.
5. **Models (`Backend/src/models/*.model.ts`)**: Define schemas, validation hooks, and indexes.

## Express Middleware Order (`Backend/src/app.ts`)

1. `app.set("trust proxy", 1)` — Trusts first reverse proxy hop for `req.ip`, secure cookies, and rate limiting.
2. `helmet(...)` — Sets `crossOriginResourcePolicy: "cross-origin"` and `crossOriginOpenerPolicy: "same-origin-allow-popups"` (supporting Google Sign-In popups).
3. Custom CORS middleware — Allows `env.CLIENT_URL` with `Access-Control-Allow-Credentials: true` and headers `Content-Type, Authorization, X-CSRF-Token`; answers `OPTIONS` with `204`.
4. `POST /api/webhooks/razorpay` — Mounted **before** `express.json()` using `express.raw({ type: "application/json", limit: "256kb" })` so raw payload bytes are preserved for HMAC-SHA256 verification.
5. `express.json({ limit: "16kb" })` and `cookieParser()`.
6. `ensureCsrfCookie` and `requireCsrf` (`Backend/src/middlewares/csrf.middleware.ts`).
7. Route mounts: `/api` (`healthRouter`), `/api/auth` (`authRouter`), `/api/account` (`accountRouter`), `/api/admin` (`adminRouter`), `/api/public` (`publicRouter`).
8. `errorHandler` (`Backend/src/middlewares/errorHandler.ts`) — Normalizes `AppError`, Mongoose `ValidationError` (`400 VALIDATION_ERROR`), Mongo duplicate key `11000` (`409 DUPLICATE_KEY`), and unexpected errors (`500`).

## Environment Configuration (`Backend/src/config/env.ts`)

Loads the first existing `.env` from `[process.cwd()/.env, Backend/.env, repo/.env]` via `process.loadEnvFile` and validates with Zod:

| Variable | Default / Requirement | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `"development"` (`development \| test \| production`) | Runtime mode, cookie `secure` flag, mailer strictness |
| `PORT` | `5000` (`1..65535`) | HTTP + Socket.IO listening port |
| `MONGO_URI` | `""` | MongoDB connection string (warns and skips connect if empty) |
| `JWT_SECRET` | **Required**, min 32 chars | Signs JWT access tokens and HMAC-hashes OTP codes |
| `ACCESS_TOKEN_EXPIRES_IN` | `"15m"` | JWT access token TTL |
| `REFRESH_TOKEN_EXPIRES_DAYS` | `7` (`1..90`) | Refresh token & cookie TTL in days |
| `CLIENT_URL` | `"http://localhost:5173"` | Allowed CORS origin |
| `GOOGLE_CLIENT_ID` | `""` | Google OAuth2 client ID (`503 GOOGLE_NOT_CONFIGURED` if empty) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | `""` / `"no-reply@ishanicollection.local"` | Nodemailer SMTP; logs to console in dev/test if incomplete, throws in production |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | `""` | Cloudinary v2 SDK (`503 CLOUDINARY_NOT_CONFIGURED` if empty) |
| `REDIS_URL` | `""` | Optional Upstash/Redis URL for Socket.IO pub/sub adapter |
| `SOCKET_IO_ENABLED` | `"true"` | Enables/disables Socket.IO server |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `""` | Razorpay checkout, verification, refunds, and webhook HMAC |

## Startup & Background Maintenance (`Backend/server.ts`)

`startServer()` creates an `http.Server` wrapping `createApp()`, connects to MongoDB (`connectDB()`), initializes Socket.IO (`initSocketServer(httpServer)` with optional Redis adapter), runs `runUnverifiedCleanup()` immediately and on a 1-hour `.unref()`ed interval (deleting unverified non-Google `user` accounts older than 24 hours along with their `OtpToken` records), and binds `httpServer.listen(env.PORT)`.
