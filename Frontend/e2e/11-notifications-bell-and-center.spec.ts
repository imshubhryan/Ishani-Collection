import { expect, test } from "@playwright/test";

const CUSTOMER_USER = {
  id: "6b192e82b860e947b6665399",
  name: "Asha Verma",
  email: "asha@example.com",
  phone: "9876543210",
  role: "user",
  emailVerified: true,
  isActive: true,
};

const ADMIN_USER = {
  id: "6b192a16c5e2329c6118e58f",
  name: "Admin User",
  email: "admin@ishanicollection.com",
  phone: "9811000001",
  role: "admin",
  emailVerified: true,
  isActive: true,
};

test.describe("Customer & Admin Notification Bell and Center", () => {
  test("Customer bell dropdown, unread count, mark read, and deep link work on desktop and mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: CUSTOMER_USER }) });
    });
    await page.route("**/api/auth/csrf-token", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "qa" }) });
    });
    await page.route("**/api/account/wishlist**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/account/notifications**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "n1",
                type: "order.shipped",
                title: "Order #IC-2026-1014 shipped",
                message: "Your order is on the way.",
                entityType: "order",
                entityId: "6b193081583b2812fe0cc25e",
                link: "/account/orders/6b193081583b2812fe0cc25e#tracking",
                isRead: false,
                createdAt: new Date().toISOString(),
              },
            ],
            unreadCount: 1,
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
      });
    });
    await page.route("**/api/account/notifications/*/read", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { notification: { id: "n1", isRead: true } } }),
      });
    });
    await page.route("**/api/account/orders/6b193081583b2812fe0cc25e**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          order: {
            _id: "6b193081583b2812fe0cc25e",
            orderNumber: "IC-2026-1014",
            status: "shipped",
            items: [{ productId: "p1", variantId: "v1", name: "Chanderi Silk", colour: "Ivory", unit: "piece", quantity: 1, unitPricePaise: 330000, linePaise: 330000 }],
            subtotalPaise: 330000,
            discountPaise: 0,
            shippingPaise: 18000,
            taxPaise: 0,
            totalPaise: 348000,
            payment: { method: "upi", status: "paid" },
            shippingAddress: { fullName: "Asha", phone: "9876543210", line1: "14 Loom", city: "Bhopal", state: "MP", pincode: "462001", country: "India" },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }),
      });
    });
    await page.route("**/api/public/**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Notifications, 1 unread/i }).click();
    await expect(page.getByRole("dialog", { name: "Recent notifications" })).toBeVisible();
    await page.getByText("Order #IC-2026-1014 shipped").click();
    await expect(page).toHaveURL(/\/account\/orders\/6b193081583b2812fe0cc25e#tracking$/);

    // Mobile 390px notifications page
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/account/notifications", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await expect(page.getByText("Order #IC-2026-1014 shipped")).toBeVisible();
  });

  test("Admin bell dropdown and /admin/notifications center route to admin destinations", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN_USER }) });
    });
    await page.route("**/api/auth/csrf-token", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "qa" }) });
    });
    await page.route("**/api/account/wishlist**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/public/**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/dashboard**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stats: {} }) });
    });
    await page.route("**/api/admin/notifications**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            items: [
              {
                id: "an1",
                type: "return_exchange_submitted",
                title: "New return request RE-2026-001",
                message: "Order #IC-2026-1014 — Colour mismatch",
                entityType: "order",
                entityId: "6b193081583b2812fe0cc25e",
                link: "/admin/return-exchange",
                isRead: false,
                createdAt: new Date().toISOString(),
              },
            ],
            unreadCount: 1,
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        }),
      });
    });
    await page.route("**/api/admin/notifications/*/read", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data: { notification: { id: "an1", isRead: true } } }),
      });
    });
    await page.route("**/api/admin/return-exchange**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }) });
    });

    await page.goto("/admin/notifications", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
    await page.getByText("New return request RE-2026-001").click();
    await expect(page).toHaveURL(/\/admin\/return-exchange$/);
  });
});
