# Coupons

Implemented in `Backend/src/models/coupon.model.ts`, `Backend/src/services/coupon.service.ts`, `Backend/src/services/checkout.service.ts`, and `Backend/src/services/order.service.ts`.

## Schema & Rule Evaluation (`coupon.model.ts`, `coupon.service.ts`)

- **Types**: `percent` (`1..100`, optional `maxDiscountPaise` cap) and `flat` (paise, `>= 100` on update).
- **Eligibility Rules (`evaluateCouponRules`)**:
  1. `isActive === true`
  2. Schedule window: `now >= startsAt` (if set) and `now <= endsAt` (if set)
  3. Minimum order: `subtotalPaise >= minOrderPaise`
  4. Global limit: `usedCount < usageLimit` (when `usageLimit !== null`)
  5. Per-user limit: `userUsageCount < perUserLimit` (when `perUserLimit !== null`), where `userUsageCount = Order.countDocuments({ userId, couponCode, status: { $ne: "cancelled" } })`
- **Discount Calculation**:
  - `percent`: `Math.round((subtotalPaise * value) / 100)`, capped at `maxDiscountPaise` if `>= 0`.
  - `flat`: `value`, clamped to `[0, subtotalPaise]`.

## Concurrency Safety & Rollback

- **Atomic Global Increment (`checkout.service.ts`)**:
  - Inside the checkout MongoDB transaction, `Coupon.findOneAndUpdate` filters `{ code, isActive: true, ...(usageLimit !== null ? { usedCount: { $lt: usageLimit } } : {}) }` and executes `{ $inc: { usedCount: 1 } }`.
  - If the filter matches nothing (e.g. concurrent checkout exhausted `usageLimit`), the transaction aborts with `400 COUPON_EXHAUSTED`.
- **Automatic Rollback**:
  - **Razorpay init failure (`checkout.service.ts`)**: If `createRazorpayOrder` fails after the transaction commits, decrements `Coupon.usedCount` (`{ code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }`).
  - **Order cancellation (`order.service.ts`)**: When `updateStatus` transitions an order to `cancelled`, decrements `Coupon.usedCount` inside the same MongoDB transaction.

## Admin Management (`/api/admin/coupons`)

- Create (`POST /api/admin/coupons`), update (`PATCH /api/admin/coupons/:id`), and list/filter (`GET /api/admin/coupons` with `isActive` boolean query parsing and nullable field handling). All mutations record `COUPON_CREATE` / `COUPON_UPDATE` audit logs.
