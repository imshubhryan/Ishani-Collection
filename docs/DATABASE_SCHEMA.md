# Database Schema (MongoDB / Mongoose 9)

All 17 Mongoose models live in `Backend/src/models/*.model.ts`.

## Entity Overview

| Model | File | Key Fields | Indexes |
| --- | --- | --- | --- |
| `User` | `user.model.ts` | `name`, `email`, `passwordHash` (`select: false`), `googleId`, `phone`, `avatarUrl`, `avatarPublicId`, `role` (`user \| admin`), `emailVerified`, `isActive`, `failedLoginAttempts`, `lockUntil`, `lastPasswordChangedAt`, `notificationPreferences` | Unique `{ email: 1 }`; Unique+Sparse `{ googleId: 1 }` |
| `RefreshToken` | `refreshToken.model.ts` | `userId` (`User`), `tokenHash`, `expiresAt`, `revokedAt`, `userAgent`, `ip` | Unique `{ tokenHash: 1 }`; `{ userId: 1 }`; TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`); `{ userId: 1, revokedAt: 1 }` |
| `OtpToken` | `otpToken.model.ts` | `userId` (`User`), `purpose` (`verify_email \| reset_password`), `otpHash`, `expiresAt`, `attempts`, `lastSentAt` | `{ userId: 1 }`; TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`); `{ userId: 1, purpose: 1 }` |
| `Address` | `address.model.ts` | `userId` (`User`), `fullName`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`, `pincode`, `label` (`Home \| Work \| Other`), `isDefault` | `{ userId: 1 }`; `{ userId: 1, isDefault: -1, updatedAt: -1 }` |
| `Category` | `category.model.ts` | `name`, `slug`, `image` (`{ url, publicId }` \| `null`), `isActive`, `sortOrder` | Unique `{ slug: 1 }`; `{ sortOrder: 1, name: 1 }` |
| `Collection` | `collection.model.ts` | `name`, `slug`, `description`, `banner` (`{ url, publicId }` \| `null`), `isActive` | Unique `{ slug: 1 }`; `{ name: 1 }` |
| `Product` | `product.model.ts` | `name`, `slug`, `description`, `category` (`Category`), `collections` (`[Collection]`), `workType` (`Printed \| Embroidered \| Woven \| Plain \| Handwork`), `composition`, `width`, `care`, `origin`, `saleUnit` (`metre \| piece \| set`), `minOrderQty`, `orderStep`, `pricePaise`, `mrpPaise`, `gstPercent` (`0..28`), `sku`, `variants[]`, `tags[]`, `isActive`, `isFeatured`, `isArchived` | Unique `{ slug: 1 }`, `{ sku: 1 }`; `{ category: 1 }`, `{ isActive: 1 }`, `{ isArchived: 1 }`; Text `{ name: "text", sku: "text", tags: "text" }` |
| `Wishlist` | `wishlist.model.ts` | `userId` (`User`), `productId` (`Product`), `variantId`, `addedAt` | `{ userId: 1 }`; Unique `{ userId: 1, productId: 1 }` |
| `Coupon` | `coupon.model.ts` | `code`, `type` (`percent \| flat`), `value`, `maxDiscountPaise`, `minOrderPaise`, `startsAt`, `endsAt`, `usageLimit`, `perUserLimit`, `usedCount`, `isActive` | Unique `{ code: 1 }`; `{ isActive: 1 }` |
| `Order` | `order.model.ts` | `orderNumber`, `userId` (`User`), `items[]`, `shippingAddress`, `subtotalPaise`, `shippingPaise`, `discountPaise`, `taxPaise`, `totalPaise`, `couponCode`, `payment`, `status`, `statusHistory[]`, `tracking`, `notes` | Unique `{ orderNumber: 1 }`; `{ userId: 1 }`, `{ "payment.gatewayOrderId": 1 }`, `{ "payment.gatewayPaymentId": 1 }`, `{ status: 1 }`; `{ createdAt: -1, status: 1 }` |
| `WebhookEvent` | `webhookEvent.model.ts` | `eventId`, `event`, `entityId`, `processedAt` | Unique `{ eventId: 1 }` |
| `Banner` | `banner.model.ts` | `image` (`{ url, publicId }`), `title`, `subtitle`, `link`, `placement` (`hero \| strip`), `sortOrder`, `isActive`, `startsAt`, `endsAt` | `{ placement: 1 }`, `{ isActive: 1 }`, `{ placement: 1, sortOrder: 1 }` |
| `ContentPage` | `contentPage.model.ts` | `slug`, `title`, `body`, `isPublished` | Unique `{ slug: 1 }`; `{ isPublished: 1 }` |
| `Faq` | `faq.model.ts` | `question`, `answer`, `order`, `isActive` | `{ isActive: 1 }`; `{ isActive: 1, order: 1 }` |
| `Settings` | `settings.model.ts` | `storeName`, `supportEmail`, `whatsappNumber`, `supportHours`, `shippingFlatRatePaise`, `freeShippingAbovePaise`, `gstNumber`, `lowStockThreshold`, `announcementText`, `socialLinks` | Collection `"settings"` (singleton document) |
| `Notification` | `notification.model.ts` | `recipientId`, `recipientType` (`admin \| customer`), `type`, `title`, `message`, `entityType` (`order \| product \| customer \| inventory \| system`), `entityId`, `link`, `isRead`, `readAt`, `eventId` | Unique `{ eventId: 1 }`; `{ recipientId: 1, recipientType: 1, createdAt: -1 }`; `{ recipientId: 1, isRead: 1 }`; `{ recipientType: 1, isRead: 1, createdAt: -1 }` |
| `AuditLog` | `auditLog.model.ts` | `adminId` (`User`), `action`, `entityType` (`auth \| product \| category \| collection \| inventory \| order \| customer \| coupon \| banner \| content \| settings`), `entityId`, `before`, `after`, `ip`, `createdAt` | `{ adminId: 1 }`, `{ action: 1 }`, `{ entityType: 1 }`, `{ entityId: 1 }`, `{ createdAt: 1 }`, `{ createdAt: -1, entityType: 1 }` |

## Embedded Subdocuments & Enums

### `Product.variants` (`_id: true`, min 1 variant)
- `colourName`, `colourHex`, `sku`, `stockQty` (`min: 0`, `default: 0`)
- `images[]` (`_id: false`, max 8): `{ url: String, publicId: String }`

### `Order.items` (`_id: false`)
- `productId`, `variantId`, `name`, `colour`, `image`, `unit` (`metre | piece | set`), `quantity` (`min: 0.25`), `unitPricePaise`, `linePaise`

### `Order.payment`
- `method`: `"razorpay" | "upi" | "card" | "netbanking" | "cod"`
- `status`: `"pending" | "processing" | "verification_pending" | "paid" | "failed" | "cancelled" | "refund_initiated" | "refunded" | "partially_refunded"`
- `currency`: `"INR"`
- `gatewayOrderId`, `gatewayPaymentId`, `gatewaySignature`, `paidAt`, `failureReason`
- `refundedPaise` (`default: 0`), `refundIds` (`[String]`), `refundInProgress` (`Boolean`), `lastRefundId`, `lastRefundStatus`

### `Order.status` & `Order.statusHistory`
- `status`: `"created" | "paid" | "packed" | "shipped" | "delivered" | "cancelled" | "return_requested" | "returned"`
- `statusHistory[]`: `{ status, note, adminId, at }`
- `tracking`: `{ courier, trackingNumber, trackingUrl }`

### Money Precision
All monetary values (`pricePaise`, `mrpPaise`, `subtotalPaise`, `shippingPaise`, `discountPaise`, `taxPaise`, `totalPaise`, `refundedPaise`, `shippingFlatRatePaise`, `freeShippingAbovePaise`, `minOrderPaise`, `maxDiscountPaise`) are stored as integer **paise** (`100 paise = ₹1`).
