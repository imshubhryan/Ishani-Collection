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

async function setupDynamicPublicMocks(
  page: Page,
  state: {
    productName: string;
    pricePaise: number;
    bannerTitle: string;
    shippingFlatRatePaise: number;
    freeShippingAbovePaise: number;
  }
) {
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
      body: JSON.stringify({ csrfToken: "qa" }),
    });
  });
  await page.route("**/api/account/wishlist**", async (route) => {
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
        data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } },
      }),
    });
  });
  await page.route("**/api/public/categories", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [{ name: "Chanderi", slug: "chanderi", sortOrder: 1 }] }),
    });
  });
  await page.route("**/api/public/collections", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
  await page.route("**/api/public/sale-campaigns/active", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ hasActiveSale: false, activeCampaignCount: 0, campaigns: [] }),
    });
  });
  await page.route("**/api/public/banners", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            _id: "b1",
            title: state.bannerTitle,
            subtitle: "Handwoven Luxury",
            link: "/shop",
            placement: "hero",
            sortOrder: 1,
            image: { url: "https://example.com/banner.webp" },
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
          supportEmail: "support@ishanicollection.com",
          shippingFlatRatePaise: state.shippingFlatRatePaise,
          freeShippingAbovePaise: state.freeShippingAbovePaise,
          platformFeePaise: 0,
        },
      }),
    });
  });
  await page.route("**/api/public/products/chanderi-silk-saree", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        product: {
          _id: "p1",
          slug: "chanderi-silk-saree",
          name: state.productName,
          pricePaise: state.pricePaise,
          saleUnit: "piece",
          category: { name: "Chanderi", slug: "chanderi" },
          variants: [{ _id: "v1", colourName: "Ivory", colourHex: "#f5f0e8", stockQty: 8 }],
        },
      }),
    });
  });
  await page.route("**/api/public/products**", async (route) => {
    if (route.request().url().includes("/chanderi-silk-saree")) {
      return route.fallback();
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: [
          {
            _id: "p1",
            slug: "chanderi-silk-saree",
            name: state.productName,
            pricePaise: state.pricePaise,
            saleUnit: "piece",
            category: { name: "Chanderi", slug: "chanderi" },
            variants: [{ _id: "v1", colourName: "Ivory", colourHex: "#f5f0e8", stockQty: 8 }],
          },
        ],
      }),
    });
  });
}

test.describe("Admin-to-Storefront Live Cache Invalidation", () => {
  test("Updates Shop, PDP, Homepage Banner, and Cart Shipping without full-page reload on desktop and mobile", async ({
    browser,
  }) => {
    const state = {
      productName: "Chanderi Silk V1",
      pricePaise: 150000,
      bannerTitle: "Heritage Weaves V1",
      shippingFlatRatePaise: 7900,
      freeShippingAbovePaise: 250000,
    };

    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const desktopPage = await desktopCtx.newPage();
    const mobilePage = await mobileCtx.newPage();

    await setupDynamicPublicMocks(desktopPage, state);
    await setupDynamicPublicMocks(mobilePage, state);

    // 1. Desktop Shop open -> admin updates product -> reconnect/online sync updates without reload
    await desktopPage.goto("/shop");
    await expect(desktopPage.getByText("Chanderi Silk V1")).toBeVisible();

    state.productName = "Chanderi Silk V2";
    state.pricePaise = 185000;
    await desktopPage.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(desktopPage.getByText("Chanderi Silk V2")).toBeVisible();
    await expect(desktopPage.getByText("₹1,850")).toBeVisible();

    // 2. Mobile PDP open -> admin updates price -> reconnect/online sync updates without reload
    await mobilePage.goto("/products/chanderi-silk-saree");
    await expect(mobilePage.locator(".ic-price-current", { hasText: "₹1,850" }).first()).toBeVisible();
    state.pricePaise = 210000;
    await mobilePage.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(mobilePage.locator(".ic-price-current", { hasText: "₹2,100" }).first()).toBeVisible();

    // 3. Homepage banner open -> admin updates banner -> updates without reload
    await desktopPage.goto("/");
    await expect(desktopPage.getByText("Heritage Weaves V1")).toBeVisible();
    state.bannerTitle = "Heritage Weaves V2";
    await desktopPage.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(desktopPage.getByText("Heritage Weaves V2")).toBeVisible();

    // 4. Cart open -> add item, then admin lowers free-shipping threshold -> Cart updates to FREE without reload
    await mobilePage.getByRole("button", { name: /Add .* to Bag/i }).first().click();
    await mobilePage.locator('a[href="/cart"]:visible').first().click();
    await expect(mobilePage.locator(".ic-summary-row", { hasText: "Shipping" }).getByText("₹79")).toBeVisible();

    state.freeShippingAbovePaise = 100000;
    await mobilePage.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(mobilePage.locator(".ic-summary-row", { hasText: "Shipping" }).getByText("FREE")).toBeVisible();

    await desktopCtx.close();
    await mobileCtx.close();
  });
});
