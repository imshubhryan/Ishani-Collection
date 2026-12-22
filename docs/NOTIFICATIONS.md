# Real-Time & Persistent Notifications

Implemented in `Backend/src/models/notification.model.ts`, `Backend/src/services/notification.service.ts`, `Backend/src/realtime/socket.ts`, `Backend/src/config/redis.ts`, and `Frontend/src/features/notifications/*`.

## Persistence & Idempotency (`notification.service.ts`)

- Every notification is persisted in MongoDB `Notification` with a unique `eventId` (e.g., `order.created:${orderId}:admin`, `order.status:${orderId}:${status}:${historyCount}:customer`).
- `createIdempotent` ignores duplicate `eventId` inserts (`11000`), ensuring Socket.IO events (`notification:new`, `notification:unread-count`) are emitted only once per unique event.
- `safeNotify` catches and logs notification errors so notification failures never break order/auth/refund transactions.

## Domain Event Triggers

| Trigger | Recipients | Type / Entity |
| --- | --- | --- |
| Order placed (COD or online payment captured) | Admin + Customer | `order` |
| Order status changed (`paid \| packed \| shipped \| delivered \| cancelled \| returned`) | Customer (+ Admin on `paid`, `cancelled`) | `order` |
| Tracking updated (`courier`, `trackingNumber`, `trackingUrl`) | Customer | `order` |
| Refund recorded / processed | Customer | `order` |
| Payment failed (`!dismissed`) | Customer | `order` |
| Variant stock `<= lowStockThreshold` (`out_of_stock` / `low_stock`) | Admin | `inventory` |
| New customer registered / Google sign-up | Admin | `customer` |

## Socket.IO & Redis Pub/Sub Adapter (`socket.ts`, `redis.ts`)

- **Authentication (`io.use`)**: Reads `accessToken` cookie from `socket.handshake.headers.cookie`, verifies JWT, confirms active user, and rejects tokens issued before `lastPasswordChangedAt` (`UNAUTHENTICATED`).
- **Room Isolation**:
  - `role === "admin"` → joins `"admin:notifications"`
  - `role === "user"` → joins `"user:${userId}"`
- **Redis Adapter**: When `REDIS_URL` is configured, creates `ioredis` `pubClient` and `subClient` (`lazyConnect: true`, `connectTimeout: 8000`, exponential backoff up to `10_000ms`) and attaches `@socket.io/redis-adapter`. If `REDIS_URL` is unset or initial connect fails, falls back gracefully to single-instance Socket.IO mode without crashing.
- **Health Exposure**: `GET /api/health` includes `getSocketHealth()` (`{ enabled, initialized, redis }`).

## Reconnect & Pagination (`notification.controller.ts`)

- Both `/api/account/notifications` and `/api/admin/notifications` consume Zod-validated `res.locals.validatedQuery`, safely handling `page`, `limit`, boolean `unreadOnly`, and `?since=ISO_DATE` for reconnect catch-up.
- Frontend `NotificationBell` and `NotificationsPage` separate initial `isLoading`, `isRefreshing`, `error`, and empty (`"No notifications"`) states, and are not coupled to Socket.IO connection status.
