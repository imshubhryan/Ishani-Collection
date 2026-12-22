import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const ARTIFACT_DIR =
  "C:/Users/MANISHA KUMARI/.gemini/antigravity/brain/23f38b75-456a-426b-9522-011db624c2f5";

const ADMIN_USER = {
  id: "6b192a16c5e2329c6118e58f",
  name: "Admin User",
  email: "admin@ishanicollection.com",
  phone: "9811000001",
  role: "admin",
  emailVerified: true,
  isActive: true,
};

const CANCELLED_SHIPROCKET_ORDER = {
  _id: "6b193081583b2812fe0cc25e",
  orderNumber: "IC-2026-1014",
  status: "packed",
  items: [
    {
      productId: "660000000000000000000001",
      variantId: "660000000000000000000002",
      name: "Chanderi Silk",
      colour: "Ivory",
      unit: "piece",
      quantity: 1,
      unitPricePaise: 330000,
      linePaise: 330000,
    },
  ],
  subtotalPaise: 330000,
  discountPaise: 0,
  shippingPaise: 18000,
  codChargePaise: 0,
  taxPaise: 0,
  totalPaise: 348000,
  payment: { method: "upi", status: "paid", refundedPaise: 0 },
  shippingAddress: {
    fullName: "Pooja Rao",
    phone: "9848086014",
    line1: "42 Heritage Road",
    city: "Bhopal",
    state: "Madhya Pradesh",
    pincode: "462001",
    country: "India",
  },
  shippingProvider: "Shiprocket Lite",
  shipment: {
    provider: "Shiprocket Lite",
    shiprocketOrderId: "1816726623",
    shipmentId: "1812339841",
    awbCode: "",
    courierName: "",
    status: "CANCELLED",
  },
  tracking: { courier: "", trackingNumber: "", trackingUrl: "" },
  notes: "",
  statusHistory: [
    { status: "paid", note: "Payment verified", at: new Date().toISOString() },
    { status: "packed", note: "Packed at warehouse", at: new Date().toISOString() },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const MANUAL_ORDER = {
  ...CANCELLED_SHIPROCKET_ORDER,
  _id: "6b193081583b2812fe0cc25f",
  orderNumber: "IC-2026-1015",
  shippingProvider: "Manual Courier",
  shipment: undefined,
};

const DELIVERED_ORDER = {
  ...MANUAL_ORDER,
  _id: "6b193081583b2812fe0cc260",
  orderNumber: "IC-2026-1016",
  status: "delivered",
};

const CANCELLED_ORDER = {
  ...MANUAL_ORDER,
  _id: "6b193081583b2812fe0cc261",
  orderNumber: "IC-2026-1017",
  status: "cancelled",
};

async function setupAdminMocks(page: Page): Promise<void> {
  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: ADMIN_USER }),
    });
  });
  await page.route("**/api/auth/csrf-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ csrfToken: "qa-csrf-token" }),
    });
  });
  await page.route("**/api/account/wishlist**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
  await page.route("**/api/public/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } },
      }),
    });
  });
  await page.route("**/api/admin/shipments**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [CANCELLED_SHIPROCKET_ORDER],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      }),
    });
  });
  await page.route(`**/api/admin/orders/${CANCELLED_SHIPROCKET_ORDER._id}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: CANCELLED_SHIPROCKET_ORDER }),
    });
  });
  await page.route(`**/api/admin/orders/${MANUAL_ORDER._id}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: MANUAL_ORDER }),
    });
  });
  await page.route(`**/api/admin/orders/${DELIVERED_ORDER._id}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: DELIVERED_ORDER }),
    });
  });
  await page.route(`**/api/admin/orders/${CANCELLED_ORDER._id}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: CANCELLED_ORDER }),
    });
  });
  await page.route("**/api/admin/settings", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        settings: {
          storeName: "Ishani Collection",
          supportEmail: "support@ishanicollection.com",
          whatsappNumber: "9811000001",
          supportHours: "Mon-Sat 10 AM - 6 PM",
          shippingProvider: "Shiprocket Lite",
          baseCourierCostPaise: 5000,
          shippingFlatRatePaise: 7900,
          freeShippingAbovePaise: 250000,
          platformFeePaise: 0,
          codChargesStatus: "verified",
          gstNumber: "",
          lowStockThreshold: 5,
          socialLinks: {},
        },
      }),
    });
  });
}

test.describe("Admin Shipping and Shipment Workflow Cleanup", () => {
  test("Verifies Shipments page, Order Detail separation, and Shipping & GST COD accuracy", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupAdminMocks(page);

    // 1. Shipments page & sidebar separation
    await page.goto("/admin/shipments", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: "Shipments" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Shipping & GST" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Shipments" })).toBeVisible();
    await expect(page.getByText("#IC-2026-1014")).toBeVisible();
    await expect(page.getByText("Pending AWB")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync" })).toBeDisabled();
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "admin_shipments.png"),
      fullPage: true,
    });

    // 2. Shiprocket-managed order detail with CANCELLED shipment: blocks shipped/delivered, hides duplicate manual tracking
    await page.getByRole("link", { name: "Manage" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${CANCELLED_SHIPROCKET_ORDER._id}$`));
    await expect(
      page.getByText("Shiprocket shipment is CANCELLED. This order cannot be marked as shipped or delivered.")
    ).toBeVisible();
    await expect(page.locator("#od-courier")).toHaveCount(0);
    await expect(page.locator("#od-next-status option[value='shipped']")).toHaveCount(0);
    await expect(page.locator("#od-next-status option[value='delivered']")).toHaveCount(0);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "admin_order_detail_shiprocket.png"),
      fullPage: true,
    });

    // 3. Non-Shiprocket manual fulfillment order preserves manual tracking form & neutral status placeholder
    await page.goto(`/admin/orders/${MANUAL_ORDER._id}`, { waitUntil: "networkidle" });
    await expect(page.locator("#od-courier")).toBeVisible();
    await expect(page.locator("#od-next-status")).toHaveValue("");
    await expect(page.locator("#od-next-status option[value='']")).toHaveText("Select next status");
    await expect(page.getByRole("button", { name: "Update Order Status" })).toBeDisabled();
    await expect(page.locator("#od-next-status option[value='shipped']")).toHaveCount(1);
    await page.locator("#od-next-status").selectOption("shipped");
    await expect(page.getByRole("button", { name: "Update Order Status" })).toBeEnabled();

    // 3b. Delivered order: no return_requested option, clear Return & Exchange message
    await page.goto(`/admin/orders/${DELIVERED_ORDER._id}`, { waitUntil: "networkidle" });
    await expect(page.locator("#od-next-status")).toHaveCount(0);
    await expect(
      page.getByText(/Customer return or exchange requests originate from the Return & Exchange process/i)
    ).toBeVisible();

    // 3c. Cancelled order: no manual transitions available
    await page.goto(`/admin/orders/${CANCELLED_ORDER._id}`, { waitUntil: "networkidle" });
    await expect(page.locator("#od-next-status")).toHaveCount(0);
    await expect(
      page.getByText(/No manual status transitions are available for this order \(cancelled\)/i)
    ).toBeVisible();

    // 4. Shipping & GST page shows verified 3% COD surcharge (no stale "Pending Shiprocket verification")
    await page.goto("/admin/shipping", { waitUntil: "networkidle" });
    await expect(page.locator("#setting-shipping-flat")).toHaveValue("79");
    await expect(page.locator("#setting-free-shipping")).toHaveValue("2500");
    await expect(page.locator("#setting-platform-fee")).toHaveValue("0");
    await expect(page.getByText(/3% of \(discounted product subtotal \+ shipping\)/i)).toBeVisible();
    await expect(page.getByText(/Pending Shiprocket verification/i)).toHaveCount(0);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "admin_shipping_gst.png"),
      fullPage: true,
    });
  });
});
