# Ishani Collection — Razorpay Payment Integration Guide

## 1. Environment Configuration

Add the following variables to `Backend/.env` (kept out of Git via `.gitignore`; placeholders are in `Backend/.env.example`):

```env
RAZORPAY_KEY_ID=rzp_test_...
RAZORPAY_KEY_SECRET=...
RAZORPAY_WEBHOOK_SECRET=...
```

- **Never** expose `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the Frontend.
- The Frontend receives only the public `keyId` dynamically from `POST /api/account/checkout` or `POST /api/account/orders/:id/razorpay-order`.

## 2. Backend API Endpoints

### Customer (`requireAuth` + CSRF)
- `POST /api/account/checkout`
  - Recomputes product prices, variant stock, coupon discounts, and store shipping rules on the server.
  - Atomically decrements variant inventory inside a MongoDB transaction.
  - Supports `"cod"` (no Razorpay modal) and `"razorpay" | "upi" | "card" | "netbanking"` (creates a Razorpay Order and returns `{ order, paymentRequired: true, razorpay: { keyId, orderId, amountPaise, currency, orderNumber, prefill } }`).
- `POST /api/account/orders/:id/razorpay-order`
  - Generates a fresh Razorpay Order for an existing unpaid/failed/cancelled order belonging to the authenticated customer.
- `POST /api/account/payments/razorpay/verify`
  - Verifies HMAC SHA256 signature (`razorpay_order_id|razorpay_payment_id` with `RAZORPAY_KEY_SECRET`), fetches payment status from Razorpay API, validates amount (`totalPaise`) and currency (`INR`), and marks the order `paid` only when `captured`.
- `POST /api/account/payments/razorpay/failure`
  - Records checkout dismissal (`cancelled`) or payment failure (`failed`) safely without cancelling valid orders or overwriting `paid` orders.

### Admin (`requireAuth` + `requireRole("admin")`)
- `POST /api/admin/orders/:id/refund`
  - Validates remaining refundable balance and triggers `razorpay.payments.refund(gatewayPaymentId, { amount, notes })`.

### Razorpay Webhook (Raw Body, No CSRF)
- **URL:** `https://<your-backend-domain>/api/webhooks/razorpay`
- Uses `express.raw({ type: "application/json" })` before `express.json()`.
- Verifies `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET` and deduplicates event IDs in MongoDB `WebhookEvent`.
- Subscribed events:
  - `payment.captured`
  - `order.paid`
  - `payment.failed`
  - `refund.created`
  - `refund.processed`

## 3. Razorpay Dashboard Setup

1. Open **Razorpay Dashboard → Account & Settings → Webhooks → + Add New Webhook**.
2. Set **Webhook URL** to `https://<your-backend-domain>/api/webhooks/razorpay`.
3. Generate a strong **Secret** and copy it into `RAZORPAY_WEBHOOK_SECRET`.
4. Enable events: `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed`.

## 4. Test Mode & Live Mode Checklist

- **Test Mode:** Use `rzp_test_...` keys and Razorpay test UPI (`success@razorpay` / `failure@razorpay`) or Razorpay test cards.
- **Live Mode Switchover:**
  1. Complete KYC & activate Live Mode in Razorpay Dashboard.
  2. Replace `RAZORPAY_KEY_ID` (`rzp_live_...`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in production environment variables.
  3. Confirm HTTPS is enabled (`NODE_ENV=production`, `CLIENT_URL=https://...`).
  4. Verify a ₹1 live test order + refund end-to-end and confirm webhook delivery logs show `200 OK`.
