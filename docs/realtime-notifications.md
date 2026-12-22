# Ishani Collection — Real-Time Notification System

## Architecture Overview

- **Backend Transport:** Socket.IO (`socket.io`) attached to the single Express 5 HTTP server (`Backend/server.ts`).
- **Authentication:** Reuses `httpOnly` `accessToken` cookie verified by `tokenService.verifyAccessToken` and checked against active MongoDB user records (`Backend/src/realtime/socket.ts`). Handshake user IDs or roles from the client are never trusted.
- **Room Isolation:**
  - Admins join `admin:notifications`.
  - Customers join `user:{authenticatedUserId}`.
- **Persistence & Idempotency:** MongoDB `Notification` model (`Backend/src/models/notification.model.ts`) enforces a unique `eventId` index so retries or duplicate triggers never create duplicate notifications.
- **Horizontal Scaling:** Optional Upstash Redis Pub/Sub adapter via `ioredis` + `@socket.io/redis-adapter` (`Backend/src/config/redis.ts`). When `REDIS_URL` is empty, Socket.IO runs cleanly in single-instance mode.

## Environment Variables

Add to `Backend/.env`:

```env
REDIS_URL=
SOCKET_IO_ENABLED=true
```

### Upstash Redis Setup (Multi-Instance / Render Production)

1. Create a Redis database in Upstash and copy the `rediss://...` connection string.
2. Set `REDIS_URL=rediss://default:<password>@<host>:<port>` in Render Environment Variables.
3. Keep `CLIENT_URL` set to your exact HTTPS storefront origin so Socket.IO CORS + `httpOnly` cookies (`SameSite=Lax`/`None`) work over `wss://`.
4. Render supports sticky WebSocket connections on standard web services; with `REDIS_URL` configured, notifications published on any instance broadcast to all connected admin/customer sockets across instances.

## Socket.IO Events

- `notification:new` — newly persisted notification payload
- `notification:read` — `{ id, readAt }` when marked read
- `notification:read-all` — `{ modifiedCount }` when all marked read
- `notification:unread-count` — `{ unreadCount }` live badge synchronization

## REST API Endpoints

### Customer (`/api/account/notifications`, `requireAuth`)
- `GET /api/account/notifications?page=1&limit=20&unreadOnly=false&since=<ISO>`
- `GET /api/account/notifications/unread-count`
- `PATCH /api/account/notifications/:id/read`
- `PATCH /api/account/notifications/read-all`
- `DELETE /api/account/notifications/:id`
- `DELETE /api/account/notifications/clear-read`

### Admin (`/api/admin/notifications`, `requireAuth` + `requireRole("admin")`)
- `GET /api/admin/notifications?page=1&limit=20&unreadOnly=false&since=<ISO>`
- `GET /api/admin/notifications/unread-count`
- `PATCH /api/admin/notifications/:id/read`
- `PATCH /api/admin/notifications/read-all`
- `DELETE /api/admin/notifications/:id`
- `DELETE /api/admin/notifications/clear-read`
