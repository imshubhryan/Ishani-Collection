# Business Workflows

## 1. Checkout & Inventory Reservation (`Backend/src/services/checkout.service.ts`)

1. **Product & Price Resolution**: Every cart item is resolved from MongoDB `Product` (`isActive: true, isArchived: { $ne: true }`) by `productId` or `slug`. Client-supplied prices are ignored; `unitPricePaise = Math.round(product.pricePaise)` and `linePaise = Math.round(unitPricePaise * quantity)`.
2. **Quantity & Stock Validation**: Enforces `quantity >= product.minOrderQty` (`400 MIN_ORDER_QTY`) and `variant.stockQty >= quantity` (`409 INSUFFICIENT_STOCK`).
3. **Shipping & Totals**:
   - `discountedSubtotal = Math.max(0, subtotalPaise - discountPaise)`
   - `shippingPaise = discountedSubtotal >= settings.freeShippingAbovePaise ? 0 : settings.shippingFlatRatePaise`
   - `taxPaise = 0` (GST-inclusive catalog pricing)
   - `totalPaise = Math.max(0, discountedSubtotal + shippingPaise)`
4. **MongoDB Transaction (`session.withTransaction`)**:
   - Atomically decrements `variants.$.stockQty` where `stockQty >= quantity`.
   - Atomically increments `Coupon.usedCount` (when a coupon is applied).
   - Creates `Order` (`IC-YYYYMMDD-XXXXX`, `status: "created"`, `payment.status: "pending"`).
5. **Payment Branching**:
   - **COD (`paymentMethod === "cod"`)**: Immediately emits `notifyOrderCreated` (customer + admin) and returns `{ order, paymentRequired: false }`.
   - **Online (`razorpay | upi | card | netbanking`)**: Creates a Razorpay order and returns `{ order, paymentRequired: true, razorpay }`. If Razorpay order creation fails, the order is marked `cancelled`/`failed`, items are restocked, and `Coupon.usedCount` is rolled back.

## 2. Order Lifecycle & Stock Restoration (`Backend/src/services/order.service.ts`)

Allowed status transitions (`ALLOWED_ORDER_TRANSITIONS`):

```text
created           → paid, cancelled
paid              → packed, cancelled
packed            → shipped, cancelled
shipped           → delivered
delivered         → return_requested
return_requested  → returned
cancelled         → (terminal)
returned          → (terminal)
```

- **Optimistic Status Lock**: `updateStatus` updates with `{ _id, status: currentStatus }` inside a MongoDB transaction (`409 STATUS_CONFLICT` on concurrent modification) and appends to `statusHistory`.
- **Restock & Coupon Rollback**: Transitioning to `cancelled` or `returned` restocks all `existing.items` via `Product.updateOne` (`$inc: { "variants.$.stockQty": item.quantity }`) in the same transaction. Transitioning to `cancelled` also decrements `Coupon.usedCount` if `couponCode` was used.
- **Customer Self-Cancellation**: Customers may cancel their own orders via `POST /api/account/orders/:id/cancel` when eligible.

## 3. CSV Order Export (`order.service.ts`)

- `GET /api/admin/orders/export` streams filtered orders as CSV.
- `escapeCsv` prevents spreadsheet formula injection by prefixing `'` to any value matching `/^\s*[=+\-@\t\r]/` (including leading-whitespace formula payloads) and quoting values containing `,`, `"`, `\n`, or `\r`.

## 4. Product Archive, Restore & Duplication (`catalogue.service.ts`)

- `isArchived` (catalogue archive state) and `isActive` (storefront visibility) are independent booleans.
- Restoring an archived product (`PATCH /api/admin/products/:id/restore`) sets `isArchived: false` while preserving its existing `isActive` flag.
- Duplicating a product (`POST /api/admin/products/:id/duplicate`) preserves variant subdocument `images` (`url` and `publicId`) and generates unique `slug`/`sku` values.

## 5. Customer Account & Address Rules (`account.service.ts`)

- **Addresses**: Max 10 saved addresses per user (`address.dao.ts`). Deleting the default address automatically promotes another saved address to default.
- **Sessions**: Customers can list active `RefreshToken` sessions (without `tokenHash`), revoke individual sessions, or log out all devices.
- **Account Deletion (`POST /api/account/delete`)**: Anonymizes and deactivates the user record, revokes sessions, sends confirmation email, and retains historical `Order` records for accounting integrity.
