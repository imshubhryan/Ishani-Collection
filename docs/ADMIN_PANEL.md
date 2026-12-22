# Admin Panel

The Admin Panel is a lazy-loaded CMS module mounted at `/admin/*` in `Frontend/src/app/router.tsx`.

## Routing & Bundle Architecture

- **Guard (`Frontend/src/features/auth/components/AdminRoute.tsx`)**: Waits for Redux `auth` bootstrap (`fetchCurrentUser()`), redirects unauthenticated users to `/login`, redirects non-admin users to `/`, and shows a route-matched skeleton (`getAdminSkeletonVariant(location.pathname)` in `adminSkeletonRoute.ts`) while auth state initializes.
- **Single Lazy Boundary (`Frontend/src/features/admin/AdminSection.tsx`)**: `AdminLayout` and all 17 Admin pages are bundled into one `AdminSection` chunk (`~31 kB` gzipped), keeping Admin code out of the customer storefront bundle while preventing consecutive skeleton screens when navigating between Admin routes.
- **Shell (`Frontend/src/features/admin/components/AdminLayout.tsx`)**:
  - Desktop left sidebar + mobile left slide-in drawer (`Escape` & backdrop close, body scroll lock).
  - Top navbar with breadcrumbs (`getAdminBreadcrumbs`), real-time `NotificationBell` (`scope="admin"`), and user name + avatar trigger opening `AdminProfileDrawer`.
- **Profile & Settings Side Drawer (`AdminProfileDrawer.tsx`)**:
  - Right-side drawer with two tabs: **Profile & Password** (`AdminProfilePage`) and **Store Settings** (`AdminSettingsPage`), plus a **Logout** action with loading spinner.

## Admin Routes & Modules

| Route | Page Component | Capabilities |
| --- | --- | --- |
| `/admin` | `AdminDashboardPage` | Today / 7d / 30d revenue KPIs, pending fulfillment count, `SalesTrendChart` (7d/30d bar chart), `OrderStatusDonutChart`, low-stock alerts, top-selling fabrics, latest orders |
| `/admin/products` | `AdminProductsPage` | Search, category/status (`all \| active \| hidden \| archived`)/stock filters, visibility toggle, archive/restore with confirmation, duplicate, bulk actions |
| `/admin/products/new`, `/admin/products/:id/edit` | `AdminProductFormPage` | Create/edit product metadata, per-metre/piece/set pricing, GST%, variants (colour, hex, SKU, stock), Cloudinary multi-image upload |
| `/admin/inventory` | `AdminInventoryPage` | Variant-level stock table, inline stock update with spinner, global low-stock threshold update |
| `/admin/categories` | `AdminCategoriesPage` | Category create/edit, active status, sort order, image management |
| `/admin/collections` | `AdminCollectionsPage` | Collection create/edit, active status, description, banner image |
| `/admin/orders` | `AdminOrdersPage` | Filter by status, payment status (all 9 enum values), date range, search; CSV export (`/api/admin/orders/export`) |
| `/admin/orders/:id` | `AdminOrderDetailPage` | Order items, shipping address, status transitions, tracking courier/number/URL, internal notes, Razorpay refund initiation |
| `/admin/orders/:id/invoice`, `/packing-slip` | `AdminOrderPrintPage` | Printable invoice and packing slip views |
| `/admin/customers` | `AdminCustomersPage` | Paginated customer list with search and active/blocked filter |
| `/admin/customers/:id` | `AdminCustomerDetailPage` | Customer profile, all-time `ordersCount` & `totalSpentPaise`, order list, block/unblock toggle |
| `/admin/coupons` | `AdminCouponsPage` | Create/edit coupons (`percent` / `flat`), caps, min order, schedule, `usageLimit`, `perUserLimit`, active filter |
| `/admin/banners` | `AdminBannersPage` | Upload banners with real XHR progress bar, active/scheduled placement (`hero \| strip`), delete with Cloudinary cleanup, announcement strip editor |
| `/admin/content` | `AdminContentPage` | Edit published CMS pages and manage FAQs |
| `/admin/audit-logs` | `AdminAuditLogsPage` | Filterable audit trail across auth, catalogue, inventory, orders, customers, coupons, banners, content, and settings |
| `/admin/profile` | `AdminProfilePage` | Avatar upload/change/remove (`ConfirmDialog`), read-only email & `ADMIN` badge, dirty-tracked `Full Name` editor, collapsible `Password & Security` form |
| `/admin/settings` | `AdminSettingsPage` | Vertical settings form (Store & Support, Shipping/GST/Inventory, Social Links) with dirty tracking, `beforeunload` warning, `Discard Changes`, and `Save Changes` |
| `/admin/notifications` | `NotificationsPage` | Full admin notification center (`scope="admin"`) |
