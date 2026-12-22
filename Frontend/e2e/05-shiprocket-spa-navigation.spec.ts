import { expect, test, type Page } from "@playwright/test";

const ADMIN_USER = {
  id: "6b192e82b860e947b6665301",
  name: "QA Admin",
  email: "qa-admin@ishanicollection.local",
  role: "admin",
  emailVerified: true,
  isActive: true,
};

const CUSTOMER_USER = {
  id: "6b192e82b860e947b6665399",
  name: "QA Customer",
  email: "qa-customer@ishanicollection.local",
  role: "user",
  emailVerified: true,
  isActive: true,
};

async function stubCommonPublicApis(page: Page): Promise<void> {
  await page.route("**/api/auth/csrf-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ csrfToken: "qa-csrf-token" }),
    });
  });
  await page.route("**/api/public/settings", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        settings: {
          storeName: "Ishani Collection",
          shippingProvider: "Shiprocket Lite",
          shippingFlatRatePaise: 7900,
          freeShippingAbovePaise: 250000,
          platformFeePaise: 0,
        },
      }),
    });
  });
  await page.route("**/api/public/banners**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/public/sale-campaigns/active**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/account/wishlist**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
}

test.describe("Shiprocket SPA Navigation, RBAC & Customer Tracking", () => {
  test("Admin logs in, opens Admin Shipments via sidebar, filters, paginates, and syncs", async ({ page }) => {
    await stubCommonPublicApis(page);

    let loggedIn = false;
    await page.route("**/api/auth/me", async (route) => {
      if (!loggedIn) {
        await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Unauthenticated" }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
    });
    await page.route("**/api/auth/login", async (route) => {
      loggedIn = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
    });
    await page.route("**/api/auth/refresh", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
    });
    await page.route("**/api/admin/notifications**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }) });
    });
    await page.route("**/api/admin/dashboard**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          metrics: { totalRevenuePaise: 100000, totalOrders: 2, pendingOrders: 1, totalCustomers: 2, lowStockCount: 0 },
          recentOrders: [],
          revenueSeries: [],
        }),
      });
    });

    const requestedQueries: string[] = [];
    await page.route("**/api/admin/shipments**", async (route) => {
      requestedQueries.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "ord-1001",
              orderNumber: "IC-1001",
              status: "shipped",
              shippingAddress: { fullName: "Asha", city: "Mumbai", pincode: "400001" },
              shipment: {
                shipmentId: "881001",
                awbCode: "AWB1001",
                courierName: "Delhivery Air",
                status: "In Transit",
                labelUrl: "https://shiprocket.test/label.pdf",
              },
              createdAt: "2026-12-16T10:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 20, total: 25, totalPages: 2 },
        }),
      });
    });

    await page.route("**/api/admin/orders/ord-1001/shiprocket/sync", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ order: { _id: "ord-1001", orderNumber: "IC-1001" } }),
      });
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.locator("#login-email").fill(ADMIN_USER.email);
    await page.locator("#login-password").fill("AdminPass123!");
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/admin/);

    await page.locator('a[href="/admin/shipments"]').first().click();
    await expect(page).toHaveURL(/\/admin\/shipments/);
    await expect(page.getByRole("heading", { name: /Shiprocket Shipments/i })).toBeVisible();
    await expect(page.getByText("AWB1001")).toBeVisible();
    await expect(page.getByText("Delhivery Air")).toBeVisible();
    await expect(page.getByRole("link", { name: "Manage" })).toHaveAttribute("href", "/admin/orders/ord-1001");

    // Filter + pagination + sync action
    await page.locator("#ship-bucket").selectOption("rto");
    await page.getByRole("button", { name: "Apply Filters" }).click();
    await expect.poll(() => requestedQueries.some((u) => u.includes("bucket=rto"))).toBe(true);
    await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
    await page.getByRole("button", { name: "Sync" }).first().click();
  });

  test("Customer cannot access /admin/shipments, opens My Orders -> Order Detail, refreshes tracking, and is blocked from another customer's order", async ({ page }) => {
    await stubCommonPublicApis(page);

    let loggedIn = false;
    await page.route("**/api/auth/me", async (route) => {
      if (!loggedIn) {
        await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Unauthenticated" }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: CUSTOMER_USER }) });
    });
    await page.route("**/api/auth/login", async (route) => {
      loggedIn = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: CUSTOMER_USER }) });
    });
    await page.route("**/api/auth/refresh", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: CUSTOMER_USER }) });
    });
    await page.route("**/api/account/notifications**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }) });
    });

    await page.route("**/api/account/orders**", async (route) => {
      const url = route.request().url();
      if (url.includes("other-customer-order")) {
        await route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({ message: "Order not found", code: "NOT_FOUND" }),
        });
        return;
      }
      if (url.includes("/tracking/refresh")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            order: {
              _id: "ord-cust-1",
              orderNumber: "IC-2001",
              status: "shipped",
              items: [{ productId: "p1", variantId: "v1", name: "Chanderi Silk", colour: "Ivory", image: "", unit: "metre", quantity: 1, unitPricePaise: 120000, linePaise: 120000 }],
              shippingAddress: { fullName: "QA Customer", phone: "9876543210", line1: "12 Silk Rd", city: "Mumbai", state: "Maharashtra", pincode: "400001" },
              subtotalPaise: 120000,
              shippingPaise: 7900,
              discountPaise: 0,
              taxPaise: 0,
              totalPaise: 127900,
              payment: { method: "cod", status: "pending" },
              shipment: {
                provider: "Shiprocket Lite",
                awbCode: "AWB2001",
                courierName: "Blue Dart Air",
                status: "Out for Delivery",
                estimatedDeliveryDate: "Dec 19, 2026",
                trackingUrl: "https://shiprocket.co/tracking/AWB2001",
                shipmentStatusHistory: [{ status: "Out for Delivery", at: "2026-12-16T12:00:00.000Z" }],
              },
              createdAt: "2026-12-16T10:00:00.000Z",
            },
            tracking: {
              orderId: "ord-cust-1",
              orderNumber: "IC-2001",
              orderStatus: "shipped",
              paymentStatus: "pending",
              paymentMethod: "cod",
              createdAt: "2026-12-16T10:00:00.000Z",
              shippingProvider: "Shiprocket Lite",
              tracking: { courier: "Blue Dart Air", trackingNumber: "AWB2001", trackingUrl: "https://shiprocket.co/tracking/AWB2001" },
              shipment: {
                provider: "Shiprocket Lite",
                awbCode: "AWB2001",
                courierName: "Blue Dart Air",
                status: "Out for Delivery",
                estimatedDeliveryDate: "Dec 19, 2026",
                trackingUrl: "https://shiprocket.co/tracking/AWB2001",
                shipmentStatusHistory: [{ status: "Out for Delivery", at: "2026-12-16T12:00:00.000Z" }],
              },
              statusHistory: [],
            },
          }),
        });
        return;
      }
      if (url.includes("/tracking")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            tracking: {
              orderId: "ord-cust-1",
              orderNumber: "IC-2001",
              orderStatus: "shipped",
              paymentStatus: "pending",
              paymentMethod: "cod",
              createdAt: "2026-12-16T10:00:00.000Z",
              shippingProvider: "Shiprocket Lite",
              tracking: { courier: "Blue Dart Air", trackingNumber: "AWB2001", trackingUrl: "https://shiprocket.co/tracking/AWB2001" },
              shipment: {
                provider: "Shiprocket Lite",
                awbCode: "AWB2001",
                courierName: "Blue Dart Air",
                status: "In Transit",
                estimatedDeliveryDate: "Dec 19, 2026",
                trackingUrl: "https://shiprocket.co/tracking/AWB2001",
                shipmentStatusHistory: [{ status: "Picked Up", at: "2026-12-16T11:00:00.000Z" }],
              },
              statusHistory: [],
            },
          }),
        });
        return;
      }
      if (url.includes("/ord-cust-1")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            order: {
              _id: "ord-cust-1",
              orderNumber: "IC-2001",
              status: "shipped",
              items: [{ productId: "p1", variantId: "v1", name: "Chanderi Silk", colour: "Ivory", image: "", unit: "metre", quantity: 1, unitPricePaise: 120000, linePaise: 120000 }],
              shippingAddress: { fullName: "QA Customer", phone: "9876543210", line1: "12 Silk Rd", city: "Mumbai", state: "Maharashtra", pincode: "400001" },
              subtotalPaise: 120000,
              shippingPaise: 7900,
              discountPaise: 0,
              taxPaise: 0,
              totalPaise: 127900,
              payment: { method: "cod", status: "pending" },
              shipment: {
                provider: "Shiprocket Lite",
                awbCode: "AWB2001",
                courierName: "Blue Dart Air",
                status: "In Transit",
                estimatedDeliveryDate: "Dec 19, 2026",
                trackingUrl: "https://shiprocket.co/tracking/AWB2001",
                shipmentStatusHistory: [],
              },
              createdAt: "2026-12-16T10:00:00.000Z",
            },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "ord-cust-1",
              orderNumber: "IC-2001",
              status: "shipped",
              items: [{ productId: "p1", variantId: "v1", name: "Chanderi Silk", colour: "Ivory", image: "", unit: "metre", quantity: 1, unitPricePaise: 120000, linePaise: 120000 }],
              shippingAddress: { fullName: "QA Customer", city: "Mumbai", pincode: "400001" },
              subtotalPaise: 120000,
              shippingPaise: 7900,
              discountPaise: 0,
              taxPaise: 0,
              totalPaise: 127900,
              payment: { method: "cod", status: "pending" },
              shipment: {
                provider: "Shiprocket Lite",
                awbCode: "AWB2001",
                courierName: "Blue Dart Air",
                status: "In Transit",
                estimatedDeliveryDate: "Dec 19, 2026",
              },
              createdAt: "2026-12-16T10:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
        }),
      });
    });

    await page.goto("/login", { waitUntil: "networkidle" });
    await page.locator("#login-email").fill(CUSTOMER_USER.email);
    await page.locator("#login-password").fill("CustomerPass123!");
    await page.getByRole("button", { name: /Sign In/i }).click();
    await expect(page).toHaveURL("/");

    // Unauthorized access to /admin/shipments shows Permission Denied
    await page.goto("/admin/shipments", { waitUntil: "networkidle" });
    await expect(page.getByText("Permission Denied")).toBeVisible();

    // My Orders -> Order Detail -> Tracking Timeline + Refresh Tracking
    await page.goto("/account/orders", { waitUntil: "networkidle" });
    await expect(page.getByText("Order #IC-2001")).toBeVisible();
    await expect(page.getByText(/AWB2001/)).toBeVisible();

    await page.locator('a[href="/account/orders/ord-cust-1"]').first().click();
    await expect(page).toHaveURL("/account/orders/ord-cust-1");
    await expect(page.getByText("AWB Assigned")).toBeVisible();
    await expect(page.getByText("Reached Destination Hub")).toBeVisible();
    await expect(page.getByText("Dec 19, 2026")).toBeVisible();

    await page.getByRole("button", { name: "Refresh Tracking" }).click();
    await expect(page.getByText("Out for Delivery").first()).toBeVisible();

    // Another customer's order returns 404 Order not found
    await page.goto("/account/orders/other-customer-order", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Order not found" })).toBeVisible();
  });
});
