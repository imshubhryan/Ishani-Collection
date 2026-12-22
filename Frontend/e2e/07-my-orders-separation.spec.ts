import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const ARTIFACT_DIR =
  "C:/Users/MANISHA KUMARI/.gemini/antigravity/brain/23f38b75-456a-426b-9522-011db624c2f5";

const CUSTOMER_USER = {
  id: "6b192e82b860e947b6665399",
  name: "Asha Verma",
  email: "asha@example.com",
  phone: "9876543210",
  role: "user",
  emailVerified: true,
  isActive: true,
  googleLinked: false,
  hasPassword: true,
};

const SAMPLE_ORDER_ID = "6b193081583b2812fe0cc25e";
const OTHER_ORDER_ID = "6b193081583b2812fe0cc999";

const SAMPLE_ORDER = {
  _id: SAMPLE_ORDER_ID,
  orderNumber: "IC-2026-1014",
  status: "shipped",
  items: [
    {
      productId: "660000000000000000000001",
      variantId: "660000000000000000000002",
      name: "Chanderi Silk",
      colour: "Ivory",
      saleUnit: "piece",
      quantity: 1,
      unitPricePaise: 330000,
      linePaise: 330000,
      imageUrl: "",
    },
  ],
  subtotalPaise: 330000,
  discountPaise: 0,
  shippingPaise: 18000,
  codChargePaise: 0,
  taxPaise: 0,
  totalPaise: 348000,
  payment: { method: "upi", status: "paid" },
  shippingAddress: {
    fullName: "Asha Verma",
    phone: "9876543210",
    line1: "14 Loom Street",
    city: "Bhopal",
    state: "Madhya Pradesh",
    pincode: "462001",
    country: "India",
  },
  shipment: {
    provider: "Shiprocket Lite",
    courierName: "Delhivery Air",
    awbCode: "AWB123456789",
    status: "IN_TRANSIT",
    trackingUrl: "https://shiprocket.co/tracking/AWB123456789",
    shipmentStatusHistory: [
      {
        status: "IN_TRANSIT",
        activity: "In transit to destination hub",
        location: "Bhopal Hub",
        at: new Date().toISOString(),
      },
    ],
  },
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const SAMPLE_NOTIFICATIONS = [
  {
    id: "notif-order-1",
    type: "order.created",
    title: "Order #IC-2026-1014 placed",
    message: "Thank you! Your order has been received.",
    entityType: "order",
    entityId: SAMPLE_ORDER_ID,
    link: `/account?tab=orders&orderId=${SAMPLE_ORDER_ID}`,
    isRead: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "notif-ship-1",
    type: "order.tracking_updated",
    title: "Tracking updated for #IC-2026-1014",
    message: "Shipment details updated: Delhivery Air (AWB123456789).",
    entityType: "order",
    entityId: SAMPLE_ORDER_ID,
    link: `/account/orders/${SAMPLE_ORDER_ID}#tracking`,
    isRead: false,
    createdAt: new Date().toISOString(),
  },
  {
    id: "notif-ret-1",
    type: "return_exchange_approved",
    title: "Return request approved",
    message: "Your return request has been approved.",
    entityType: "order",
    entityId: SAMPLE_ORDER_ID,
    link: "/return-exchange",
    isRead: false,
    createdAt: new Date().toISOString(),
  },
];

async function setupAccountMocks(page: Page): Promise<void> {
  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: CUSTOMER_USER }),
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
  await page.route("**/api/account/addresses", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
  await page.route("**/api/account/notifications**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          items: SAMPLE_NOTIFICATIONS,
          unreadCount: 3,
          pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
        },
      }),
    });
  });
  await page.route("**/api/account/notifications/*/read", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { notification: SAMPLE_NOTIFICATIONS[0] } }),
    });
  });
  await page.route(`**/api/account/orders/${SAMPLE_ORDER_ID}/tracking`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        tracking: {
          shipment: SAMPLE_ORDER.shipment,
          tracking: {
            courier: "Delhivery Air",
            trackingNumber: "AWB123456789",
            trackingUrl: "https://shiprocket.co/tracking/AWB123456789",
          },
        },
      }),
    });
  });
  await page.route(`**/api/account/orders/${SAMPLE_ORDER_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ order: SAMPLE_ORDER }),
    });
  });
  await page.route(`**/api/account/orders/${OTHER_ORDER_ID}**`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: { message: "Order not found." } }),
    });
  });
  await page.route("**/api/account/orders?**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [SAMPLE_ORDER],
        pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
      }),
    });
  });
  await page.route("**/api/public/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
}

test.describe("Separate My Orders from My Profile & Notification Deep Linking", () => {
  test("Desktop: My Orders opens directly, Profile has no Orders tab, refresh & ownership work", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupAccountMocks(page);

    // 1. Open My Orders directly from desktop Account menu without visiting Profile
    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "My Orders" }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);
    await expect(page.getByRole("heading", { name: "My Orders" })).toBeVisible();
    await expect(page.getByText("IC-2026-1014")).toBeVisible();
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "my_orders_desktop.png"),
      fullPage: true,
    });

    // 2. Refresh works on /account/orders
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "My Orders" })).toBeVisible();
    await expect(page.getByText("IC-2026-1014")).toBeVisible();

    // 3. Open order detail & verify refresh and back navigation work on /account/orders/:orderId
    await page.getByRole("link", { name: /View Order Details/i }).first().click();
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}$`));
    await expect(page.getByText("Chanderi Silk")).toBeVisible();
    await expect(page.getByText("AWB123456789")).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}$`));
    await expect(page.getByText("AWB123456789")).toBeVisible();
    await page.goBack({ waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/account\/orders$/);

    // 3b. Order confirmation "View Order Details" navigates directly to /account/orders/:orderId (not /account)
    await page.goto(`/order-confirmation?orderId=${SAMPLE_ORDER_ID}`, { waitUntil: "networkidle" });
    await page.getByRole("link", { name: /View Order Details/i }).click();
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}$`));

    // 4. Customer ownership check on unauthorized/non-owned order ID
    await page.goto(`/account/orders/${OTHER_ORDER_ID}`, { waitUntil: "networkidle" });
    await expect(page.getByText(/Order not found|Could not load/i)).toBeVisible();

    // 5. My Profile (/account) has NO nested Orders tab
    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "My Profile" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Profile" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Addresses" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Orders" })).toHaveCount(0);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "my_profile_desktop.png"),
      fullPage: true,
    });

    // 6. Legacy /account?tab=orders&orderId=... redirects to /account/orders/:orderId
    await page.goto(`/account?tab=orders&orderId=${SAMPLE_ORDER_ID}`, {
      waitUntil: "networkidle",
    });
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}$`));
  });

  test("Notification deep links open order details, tracking, and return/exchange directly", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupAccountMocks(page);

    await page.goto("/account/notifications", { waitUntil: "networkidle" });

    // Order notification (even with legacy ?tab=orders link) -> /account/orders/:orderId
    await page.getByText("Order #IC-2026-1014 placed").click();
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}$`));

    // Shipment notification -> /account/orders/:orderId#tracking
    await page.goto("/account/notifications", { waitUntil: "networkidle" });
    await page.getByText("Tracking updated for #IC-2026-1014").click();
    await expect(page).toHaveURL(new RegExp(`/account/orders/${SAMPLE_ORDER_ID}#tracking$`));
    await expect(page.locator("#tracking")).toBeVisible();

    // Return/exchange notification -> /return-exchange
    await page.goto("/account/notifications", { waitUntil: "networkidle" });
    await page.getByText("Return request approved").click();
    await expect(page).toHaveURL(/\/return-exchange$/);
  });

  test("Mobile (390px): Easy access to My Orders from mobile drawer without visiting Profile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupAccountMocks(page);

    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Open navigation menu/i }).click();
    await page.getByRole("link", { name: "My Orders", exact: true }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);
    await expect(page.getByRole("heading", { name: "My Orders" })).toBeVisible();
    await expect(page.getByText("IC-2026-1014")).toBeVisible();
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "my_orders_mobile.png"),
      fullPage: true,
    });
  });
});
