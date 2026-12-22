# API Reference

Base URL: `http://localhost:5000` (configurable via `PORT`). All mutating requests with active session cookies must include the `X-CSRF-Token` header matching the `csrfToken` cookie (except `POST /api/webhooks/razorpay` and public auth endpoints listed in `PUBLIC_AUTH_EXEMPT_PATHS`).

---

## 1. Health & Webhooks

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns DB/service health and Socket.IO/Redis status |
| `POST` | `/api/webhooks/razorpay` | Raw HMAC (`X-Razorpay-Signature`) | Uses `express.raw` (`256kb`), bypasses JSON parser & CSRF |

---

## 2. Public Storefront (`/api/public`)

| Method | Path | Controller | Description |
| --- | --- | --- | --- |
| `GET` | `/api/public/banners` | `publicController.listBanners` | Active scheduled banners |
| `GET` | `/api/public/pages` | `publicController.listContentPages` | Published CMS pages |
| `GET` | `/api/public/pages/:slug` | `publicController.getContentPageBySlug` | Single published CMS page |
| `GET` | `/api/public/faqs` | `publicController.listFaqs` | Active FAQs ordered by `order` |
| `GET` | `/api/public/settings` | `publicController.getSettings` | Public store contact, shipping, GST, announcement, and social links |
| `GET` | `/api/public/categories` | `publicController.listCategories` | Active categories |
| `GET` | `/api/public/collections` | `publicController.listCollections` | Active collections |

---

## 3. Authentication (`/api/auth`)

| Method | Path | Middleware | Description |
| --- | --- | --- | --- |
| `GET` | `/api/auth/csrf-token` | — | Issues/refreshes `csrfToken` cookie |
| `POST` | `/api/auth/register` | `createStrictAuthLimiter`, `validateBody(registerSchema)` | Registers user or retries unverified non-Google registration |
| `POST` | `/api/auth/verify-email` | `createStrictAuthLimiter`, `validateBody(verifyEmailSchema)` | Verifies 6-digit OTP and sets session cookies |
| `POST` | `/api/auth/resend-otp` | `createStrictAuthLimiter`, `validateBody(resendOtpSchema)` | Resends verification OTP (60s cooldown) |
| `POST` | `/api/auth/login` | `createStrictAuthLimiter`, `validateBody(loginSchema)` | Email/password login (`403 EMAIL_NOT_VERIFIED` if unverified with valid password) |
| `POST` | `/api/auth/google` | `generalAuthLimiter`, `validateBody(googleLoginSchema)` | Google ID token login/registration |
| `POST` | `/api/auth/refresh` | `generalAuthLimiter` | Rotates refresh token and issues new cookies |
| `POST` | `/api/auth/logout` | `generalAuthLimiter` | Revokes current refresh token and clears cookies |
| `POST` | `/api/auth/logout-all` | `requireAuth`, `generalAuthLimiter` | Revokes all refresh tokens for current user |
| `POST` | `/api/auth/forgot-password` | `createStrictAuthLimiter`, `validateBody(forgotPasswordSchema)` | Sends password-reset OTP |
| `POST` | `/api/auth/reset-password` | `generalAuthLimiter`, `validateBody(resetPasswordSchema)` | Verifies reset OTP, updates password, revokes sessions |
| `GET` | `/api/auth/me` | `requireAuth`, `generalAuthLimiter` | Returns current authenticated user |
| `PATCH` | `/api/auth/me` | `requireAuth`, `generalAuthLimiter`, `validateBody(updateMeSchema)` | Updates user profile |
| `POST` | `/api/auth/change-password` | `requireAuth`, `generalAuthLimiter`, `validateBody(changePasswordSchema)` | Customer password change (`403 USE_ADMIN_ACCOUNT_ENDPOINT` for admins) |

---

## 4. Customer Account, Checkout & Notifications (`/api/account`)

All routes require `requireAuth` and `generalAuthLimiter`.

| Method | Path | Extra Middleware | Description |
| --- | --- | --- | --- |
| `GET` | `/api/account/profile` | — | Fetch customer profile |
| `PATCH` | `/api/account/profile` | `validateBody(accountProfileUpdateSchema)` | Update name and phone |
| `POST` | `/api/account/profile/avatar` | `uploadAvatarMiddleware` | Upload profile picture (`ishani-collection/profile-pictures`) |
| `DELETE` | `/api/account/profile/avatar` | — | Delete Cloudinary avatar and clear DB fields |
| `GET` | `/api/account/addresses` | — | List saved addresses |
| `POST` | `/api/account/addresses` | `validateBody(addressCreateSchema)` | Create address (max 10 per user) |
| `PATCH` | `/api/account/addresses/:id` | `validateBody(addressUpdateSchema)` | Update address |
| `DELETE` | `/api/account/addresses/:id` | — | Delete address (reassigns default if needed) |
| `POST` | `/api/account/addresses/:id/default` | — | Set default address |
| `GET` | `/api/account/orders` | `validateQuery(accountOrderListQuerySchema)` | Paginated customer order history |
| `GET` | `/api/account/orders/:id` | — | Single customer order detail |
| `POST` | `/api/account/orders/:id/cancel` | `validateBody(accountCancelOrderSchema)` | Cancel eligible order (`created \| paid \| packed`) |
| `POST` | `/api/account/checkout` | `createStrictAuthLimiter`, `validateBody(checkoutCreateSchema)` | Create COD or Razorpay checkout order |
| `POST` | `/api/account/orders/:id/razorpay-order` | `createStrictAuthLimiter` | Retry Razorpay payment for pending/failed order |
| `POST` | `/api/account/payments/razorpay/verify` | `validateBody(razorpayVerifySchema)` | Verify Razorpay checkout signature & capture status |
| `POST` | `/api/account/payments/razorpay/failure` | `validateBody(razorpayFailureSchema)` | Record checkout dismissal or failure |
| `GET` | `/api/account/wishlist` | — | List wishlist items |
| `POST` | `/api/account/wishlist` | `validateBody(wishlistAddSchema)` | Add item to wishlist |
| `DELETE` | `/api/account/wishlist/:productId` | — | Remove item from wishlist |
| `POST` | `/api/account/change-password` | `createStrictAuthLimiter`, `validateBody(accountChangePasswordSchema)` | Change customer password & revoke sessions |
| `GET` | `/api/account/sessions` | — | List active sessions (`RefreshToken` metadata) |
| `DELETE` | `/api/account/sessions/:id` | `createStrictAuthLimiter` | Revoke single session |
| `POST` | `/api/account/logout-all` | `createStrictAuthLimiter` | Revoke all sessions |
| `PATCH` | `/api/account/preferences` | `validateBody(preferencesUpdateSchema)` | Update `orderEmails` / `offerEmails` |
| `POST` | `/api/account/delete` | `createStrictAuthLimiter`, `validateBody(deleteAccountSchema)` | Anonymize & deactivate customer account |
| `GET` | `/api/account/notifications` | `validateQuery(notificationListQuerySchema)` | List customer notifications (`page`, `limit`, `unreadOnly`, `since`) |
| `GET` | `/api/account/notifications/unread-count` | — | Unread notification count |
| `PATCH` | `/api/account/notifications/:id/read` | — | Mark notification read |
| `PATCH` | `/api/account/notifications/read-all` | — | Mark all customer notifications read |
| `DELETE` | `/api/account/notifications/clear-read` | — | Delete read notifications |
| `DELETE` | `/api/account/notifications/:id` | — | Delete single notification |

---

## 5. Admin CMS (`/api/admin`)

All routes require `adminRateLimiter`, `requireAuth`, and `requireRole("admin")`.

| Group | Method & Path | Description |
| --- | --- | --- |
| **Dashboard** | `GET /api/admin/dashboard` | KPI totals, 7/30-day sales series, order status distribution, low-stock variants, top fabrics |
| **Admin Account** | `GET /api/admin/account`, `PATCH /api/admin/account` | Read admin profile / update display name |
| | `POST /api/admin/account/avatar`, `DELETE /api/admin/account/avatar` | Upload / remove admin profile photo in Cloudinary |
| | `POST /api/admin/account/change-password` | Change password (`createStrictAuthLimiter`, revokes tokens, sends email, logs audit) |
| **Audit Logs** | `GET /api/admin/audit-logs` | Paginated, filtered admin audit log history |
| **Categories** | `GET /api/admin/categories`, `POST /api/admin/categories`, `PATCH /api/admin/categories/:id` | List, create, update categories |
| **Collections** | `GET /api/admin/collections`, `POST /api/admin/collections`, `PATCH /api/admin/collections/:id` | List, create, update collections |
| **Products** | `GET /api/admin/products`, `POST /api/admin/products`, `GET /api/admin/products/:id`, `PATCH /api/admin/products/:id` | Paginated list & full CRUD |
| | `POST /api/admin/products/bulk` | Bulk product actions |
| | `PATCH /api/admin/products/:id/visibility`, `/archive`, `/restore`, `POST /duplicate` | Toggle `isActive`, archive/restore `isArchived`, duplicate with images |
| **Inventory & Media** | `GET /api/admin/inventory`, `PATCH /api/admin/inventory/stock`, `PATCH /api/admin/inventory/threshold` | Variant stock list, inline stock updates, low-stock threshold |
| | `POST /api/admin/uploads/images` | Multi-image upload (up to 8 images, max 5 MB each) to Cloudinary |
| **Orders** | `GET /api/admin/orders`, `GET /api/admin/orders/export`, `GET /api/admin/orders/:id` | Filterable orders, sanitized CSV export, detail view |
| | `PATCH /api/admin/orders/:id/status`, `/tracking`, `/notes`, `POST /refund` | Status transitions, courier tracking, notes, Razorpay refund initiation |
| **Customers** | `GET /api/admin/customers`, `GET /api/admin/customers/:id`, `PATCH /api/admin/customers/:id/block` | Customer directory, detail (all-time spend/count), block/unblock |
| **Coupons** | `GET /api/admin/coupons`, `POST /api/admin/coupons`, `PATCH /api/admin/coupons/:id` | Coupon CRUD and filtering |
| **Banners & Announcement** | `GET /api/admin/banners`, `POST /api/admin/banners`, `PATCH /api/admin/banners/:id`, `DELETE /api/admin/banners/:id` | Banner CRUD + strict Cloudinary image deletion |
| | `GET /api/admin/marketing/announcement`, `PATCH /api/admin/marketing/announcement` | Storefront announcement strip text |
| **CMS & Settings** | `GET /api/admin/content-pages`, `POST`, `PATCH /:id` | CMS content pages |
| | `GET /api/admin/faqs`, `POST`, `PATCH /:id` | FAQ management |
| | `GET /api/admin/settings`, `PATCH /api/admin/settings` | Store settings (contact, shipping, GST, low-stock threshold, social links) |
| **Notifications** | `GET /api/admin/notifications`, `GET /unread-count`, `PATCH /:id/read`, `PATCH /read-all`, `DELETE /clear-read`, `DELETE /:id` | Admin notification management |
