import { expect, test, type Page } from "@playwright/test";

const CUSTOMER_USER = {
  id: "6b192e82b860e947b6665399",
  name: "Asha Verma",
  email: "asha@example.com",
  phone: "9876543210",
  role: "user",
  emailVerified: true,
  isActive: true,
};

async function setupAddressAndCheckoutMocks(page: Page): Promise<void> {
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
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/account/notifications**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } } }),
    });
  });
  await page.route("**/api/account/addresses", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            _id: "addr-1",
            fullName: "Asha Verma",
            phone: "9876543210",
            houseNumber: "14",
            street: "Loom Street",
            locality: "Palam Village",
            postOffice: "Palam Village",
            line1: "14, Loom Street",
            line2: "Palam Village",
            landmark: "Near Metro",
            city: "Dwarka",
            district: "South West Delhi",
            state: "Delhi",
            pincode: "110045",
            country: "India",
            label: "Home",
            isDefault: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      }),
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
  await page.route("**/api/public/pincode/110045", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        pincode: "110045",
        state: "Delhi",
        district: "South West Delhi",
        city: "Dwarka",
        postOffices: [
          {
            name: "Palam Village",
            branchType: "Sub Post Office",
            deliveryStatus: "Delivery",
            circle: "Delhi",
            district: "South West Delhi",
            division: "New Delhi West",
            region: "Delhi",
            block: "Dwarka",
            state: "Delhi",
          },
        ],
        multiplePostOffices: false,
        suggestedLocality: "Palam Village",
        provider: "IndiaPost",
      }),
    });
  });
  await page.route("**/api/public/pincode/400001", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        pincode: "400001",
        state: "Maharashtra",
        district: "Mumbai",
        city: "Mumbai",
        postOffices: [
          { name: "Fort", branchType: "Sub Post Office", deliveryStatus: "Delivery", circle: "Maharashtra", district: "Mumbai", division: "Mumbai", region: "Mumbai", block: "Mumbai", state: "Maharashtra" },
          { name: "Nariman Point", branchType: "Sub Post Office", deliveryStatus: "Delivery", circle: "Maharashtra", district: "Mumbai", division: "Mumbai", region: "Mumbai", block: "Mumbai", state: "Maharashtra" },
        ],
        multiplePostOffices: true,
        suggestedLocality: null,
        provider: "IndiaPost",
      }),
    });
  });
  await page.route("**/api/public/pincode/500999", async (route) => {
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({
        message: "Postal PIN lookup service is temporarily unavailable. You can enter city, district, and state manually.",
      }),
    });
  });
  await page.route("**/api/public/shipping/serviceability**", async (route) => {
    const url = route.request().url();
    const is400001 = url.includes("400001");
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        configured: true,
        pincode: is400001 ? "400001" : "110045",
        serviceable: true,
        recommendedCourierId: 10,
        couriers: [
          {
            courierCompanyId: 10,
            courierName: "Delhivery Air",
            rate: 120,
            etd: "Dec 20, 2026",
            estimatedDeliveryDays: "3",
            codAvailable: !is400001,
          },
        ],
      }),
    });
  });
  await page.route("**/api/public/banners**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/public/categories**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/public/collections**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/public/sale-campaigns/active**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
  });
  await page.route("**/api/public/products**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            _id: "660000000000000000000001",
            slug: "chanderi-silk",
            name: "Chanderi Silk",
            category: { name: "Silk", slug: "silk" },
            collections: [],
            saleUnit: "piece",
            minOrderQty: 1,
            orderStep: 1,
            pricePaise: 90000,
            effectivePricePaise: 90000,
            variants: [
              { _id: "660000000000000000000002", colourName: "Ivory", colourHex: "#F5F2EB", stockQty: 20, images: [] },
            ],
            images: [],
            isActive: true,
          },
        ],
        pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
      }),
    });
  });
}

test.describe("Indian Address Management & PIN Code Auto-Detection", () => {
  test("Desktop (1440px): PIN lookup, multiple post offices, invalid PIN, manual fallback, and COD serviceability", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupAddressAndCheckoutMocks(page);

    // 1. Profile -> Saved Addresses: test invalid PIN, single post office, multiple post offices, fallback
    await page.goto("/account", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Addresses" }).click();
    await page.getByRole("button", { name: "+ Add Address" }).click();

    await page.locator("#addr-pincode").fill("012345");
    await expect(page.getByText(/cannot start with 0/i)).toBeVisible();

    await page.locator("#addr-pincode").fill("110045");
    await expect(page.locator("#addr-city")).toHaveValue("Dwarka");
    await expect(page.locator("#addr-district")).toHaveValue("South West Delhi");
    await expect(page.locator("#addr-state")).toHaveValue("Delhi");
    await expect(page.locator("#addr-locality")).toHaveValue("Palam Village");

    // Changing PIN to multiple post offices clears locality selection & requires user pick
    await page.locator("#addr-pincode").fill("400001");
    await expect(page.locator("#addr-post-office")).toBeVisible();
    await expect(page.locator("#addr-post-office")).toHaveValue("");
    await page.locator("#addr-post-office").selectOption("Nariman Point");
    await expect(page.locator("#addr-locality")).toHaveValue("Nariman Point");

    // Lookup failure allows manual fallback
    await page.locator("#addr-pincode").fill("500999");
    await expect(page.locator(".ic-alert-error").getByText(/temporarily unavailable/i)).toBeVisible();
    await page.locator("#addr-city").fill("Hyderabad");
    await expect(page.locator("#addr-city")).toHaveValue("Hyderabad");

    // 2. Checkout: saved address selection + COD unavailability for 400001
    await page.goto("/shop", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Add to Bag/i }).first().click();
    await page.locator('a[href="/cart"]').first().click();
    await page.getByRole("link", { name: /Checkout/i }).first().click();
    await expect(page).toHaveURL(/\/checkout/);

    await expect(page.locator("#checkout-pincode")).toHaveValue("110045");
    await page.locator("#checkout-pincode").fill("400001");
    await expect(page.locator("#checkout-post-office")).toBeVisible();
    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(page.getByText(/COD unavailable for this PIN code/i)).toBeVisible();
  });

  test("Mobile (390px): Address form with PIN auto-detection renders cleanly without overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupAddressAndCheckoutMocks(page);

    await page.goto("/account", { waitUntil: "networkidle" });
    await page.getByRole("tab", { name: "Addresses" }).click();
    await page.getByRole("button", { name: "+ Add Address" }).click();

    await page.locator("#addr-pincode").fill("110045");
    await expect(page.locator("#addr-city")).toHaveValue("Dwarka");
    await expect(page.locator("#addr-state")).toHaveValue("Delhi");

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});
