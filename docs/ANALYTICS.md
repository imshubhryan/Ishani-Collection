# Analytics & Dashboard Aggregations

Implemented in `Backend/src/dao/adminDashboard.dao.ts`, `Backend/src/services/adminDashboard.service.ts`, and `Frontend/src/features/admin/pages/AdminDashboardPage.tsx`.

## Endpoint

`GET /api/admin/dashboard` (Admin-only, `adminRateLimiter`).

## MongoDB Aggregation Rules (`adminDashboard.dao.ts`)

1. **Revenue Eligibility (`REVENUE_STATUSES`)**:
   - Includes orders with `status in ["paid", "packed", "shipped", "delivered"]` and `"payment.status": { $ne: "refunded" }`.
   - Excludes fully refunded orders and subtracts partial `payment.refundedPaise` (`max(0, totalPaise - ifNull(payment.refundedPaise, 0))`).
2. **Daily Sales Series (`getDailySalesSince`)**:
   - Groups matching orders by UTC `%Y-%m-%d` over the last 30 UTC days (`startOf30Days`).
   - `adminDashboard.service.ts` zero-fills missing dates (`buildDenseSeries`) to produce `series30`, `series7` (last 7 days), and today's totals, plus `en-IN` UTC short date labels.
3. **Order Status Distribution (`getOrderStatusCounts`)**:
   - Aggregates `$group` on `$status` across **all** orders in MongoDB (no client-side 100-order cap), returning counts for all 8 statuses (`created`, `paid`, `packed`, `shipped`, `delivered`, `cancelled`, `return_requested`, `returned`).
4. **Pending Fulfillment (`getPendingOrdersCount`)**:
   - Counts orders with `status in ["created", "paid", "packed"]`.
5. **Top-Selling Fabrics (`getTopSellingFabrics`, limit 5)**:
   - Applies the same revenue filter and refund-adjusted `netRatio = (totalPaise - refundedPaise) / totalPaise`, unwinds `$items`, groups by `productId`, and sums `quantity` and `round(items.linePaise * netRatio, 0)`.
6. **Low-Stock Variants (`getLowStockVariants`, limit 8)** & **Latest Orders (`getLatestOrders`, limit 6)**:
   - Filters active, non-archived products where `variants.stockQty <= settings.lowStockThreshold` (default `5`), sorted ascending by `stockQty`.

## Frontend Visualization

- **KPI Grid**: Today's Revenue, Last 7 Days, Last 30 Days, Pending Fulfillment (2-column grid on mobile).
- **Charts**: `SalesTrendChart` (7d/30d toggleable bar chart) alongside `OrderStatusDonutChart` (2-column row on desktop, stacked on mobile).
