# Payments & Refunds (Razorpay Standard Checkout)

Implemented across `Backend/src/services/paymentGateway.service.ts`, `Backend/src/services/checkout.service.ts`, `Backend/src/services/order.service.ts`, `Frontend/src/features/payments/razorpayClient.ts`, and `Frontend/src/features/payments/paymentApi.service.ts`.

## Gateway Wrapper (`paymentGateway.service.ts`)

- `RazorpayPaymentGateway` implements `IPaymentGateway` and lazily caches the `Razorpay` SDK instance against `(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET)`.
- `isConfigured()` requires both `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; returns `503 PAYMENT_GATEWAY_NOT_CONFIGURED` when unconfigured.
- Never exposes `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the frontend (only `keyId` is returned in checkout initialization).

## Checkout & Verification Flow

1. **Order Creation (`POST /api/account/checkout`)**:
   - Validates cart, computes server-side totals, reserves stock & coupon inside a MongoDB transaction.
   - Calls `paymentGateway.createRazorpayOrder({ amountPaise: totalPaise, currency: "INR", receipt: orderNumber })` (integer `amountPaise >= 100`, receipt truncated to 40 chars).
2. **Client Verification (`POST /api/account/payments/razorpay/verify`)**:
   - Idempotent return if already `paid` with matching `gatewayPaymentId`.
   - Verifies `order.payment.gatewayOrderId === razorpay_order_id`.
   - Verifies HMAC-SHA256 signature (`${razorpayOrderId}|${razorpayPaymentId}` with `RAZORPAY_KEY_SECRET`) using `crypto.timingSafeEqual`.
   - Fetches authoritative payment state from Razorpay (`client.payments.fetch(razorpay_payment_id)`), confirming `rzPayment.order_id`, `rzPayment.amount === order.totalPaise`, and `rzPayment.currency === "INR"`.
   - Branches:
     - `"captured"` → `markOrderPaymentCaptured` (atomic `"payment.status": { $ne: "paid" }` update, moves `created → paid`, emits `notifyOrderCreated` + `notifyOrderStatusChanged`).
     - `"authorized"` or `"created"` → sets `payment.status = "verification_pending"` until webhook confirmation.
     - Other → sets `payment.status = "failed"`, emits `notifyPaymentFailed`, throws `400 PAYMENT_NOT_CAPTURED`.
3. **Failure & Retry (`POST /api/account/payments/razorpay/failure`, `POST /api/account/orders/:id/razorpay-order`)**:
   - Dismissal sets `payment.status = "cancelled"`; gateway failure sets `"failed"` and notifies.
   - Retry is allowed for `RETRYABLE_PAYMENT_STATUSES` (`pending | failed | cancelled | verification_pending`) on non-terminal orders (`!cancelled && !returned && !delivered`), creating a new Razorpay order (`${orderNumber}-R...`).

## Webhooks (`POST /api/webhooks/razorpay`)

- Mounted before `express.json()` with `express.raw({ type: "application/json", limit: "256kb" })`.
- Verifies `X-Razorpay-Signature` via `crypto.timingSafeEqual` against `RAZORPAY_WEBHOOK_SECRET` (`401 INVALID_WEBHOOK_SIGNATURE`, or `503 WEBHOOK_SECRET_NOT_CONFIGURED`).
- **Idempotency (`WebhookEvent`)**: Inserts `{ eventId, event, entityId, processedAt }` where `eventId = x-razorpay-event-id || sha256("${event}:${entityId}:${rawBody}")`. Mongo duplicate key `11000` short-circuits with `{ received: true, duplicate: true }`.
- **Handled Events**:
  - `payment.captured`, `order.paid` → verifies `amount === order.totalPaise`, calls `markOrderPaymentCaptured`.
  - `payment.failed` → updates `payment.status = "failed"` (if not already `paid`).
  - `refund.created`, `refund.processed` → idempotently tracks `refundIds[]` and `refundedPaise`, handling out-of-order `refund.processed` and settling `refund_initiated → refunded | partially_refunded`.

## Admin Refunds (`POST /api/admin/orders/:id/refund`)

- **Atomic Concurrency Lock (`order.service.ts`)**:
  - `Order.findOneAndUpdate` requires `payment.status in ["paid", "partially_refunded"]`, `payment.refundInProgress !== true`, and `refundedPaise + amountPaise <= totalPaise`, setting `payment.refundInProgress = true`.
  - Prevents concurrent duplicate refunds (`409 REFUND_IN_PROGRESS`) and over-refunding (`400 REFUND_EXCEEDS_PAID`).
- Calls `paymentGateway.refund(...)`; resets `refundInProgress = false` on failure.
- Records `refundId` via `$addToSet` with guard `"payment.refundIds": { $ne: refundId }` (preventing double-counting if webhook raced), updates `refundedPaise` and `payment.status` (`refund_initiated | partially_refunded | refunded`), logs `ORDER_REFUND` audit entry, and emits `notifyOrderRefunded`.
