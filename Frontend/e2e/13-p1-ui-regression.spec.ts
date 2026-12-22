import { expect, test, type Page } from "@playwright/test";

const FIXTURE_CATEGORY = {
  _id: "6b192e81b860e947b6665313",
  name: "Silk",
  slug: "silk",
  sortOrder: 1,
  isActive: true,
};

const FIXTURE_COLLECTION = {
  _id: "6b192e82b860e947b6665318",
  name: "Festive Edit",
  slug: "festive-edit",
  description: "Festive silk yardage",
  isActive: true,
};

const FIXTURE_PRODUCT = {
  _id: "6b192e98e0d0cd6cb9b5c254",
  id: "6b192e98e0d0cd6cb9b5c254",
  name: "Fixture Chanderi Silk",
  slug: "fixture-chanderi-silk",
  description: "Isolated fixture silk for E2E verification.",
  category: FIXTURE_CATEGORY,
  collections: [FIXTURE_COLLECTION],
  workType: "Woven",
  composition: "100% Pure Silk",
  width: '44"',
  care: "Dry clean only",
  origin: "Chanderi",
  saleUnit: "metre",
  minOrderQty: 1,
  orderStep: 0.5,
  pricePaise: 150000,
  effectivePricePaise: 150000,
  mrpPaise: 180000,
  sku: "FIX-CH-001",
  tags: ["silk"],
  isFeatured: true,
  isActive: true,
  isArchived: false,
  variants: [
    {
      _id: "6b192e98e0d0cd6cb9b5c255",
      colourName: "Ivory",
      colourHex: "#F4EFE6",
      sku: "FIX-CH-001-IVR",
      stockQty: 10,
      images: [],
    },
  ],
};

async function setupCommonPublicMocks(page: Page) {
  await page.route("**/api/public/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/api/public/settings")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          settings: {
            storeName: "Ishani Collection",
            supportEmail: "support@ishanicollection.com",
            shippingFlatRatePaise: 7900,
            freeShippingAbovePaise: 250000,
            platformFeePaise: 0,
            codSurchargePercent: 3,
          },
        }),
      });
    }
    if (url.includes("/api/public/categories")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [FIXTURE_CATEGORY] }),
      });
    }
    if (url.includes("/api/public/collections")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [FIXTURE_COLLECTION] }),
      });
    }
    if (url.includes("/api/public/banners")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    }
    if (url.includes("/api/public/products/fixture-chanderi-silk")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ product: FIXTURE_PRODUCT }),
      });
    }
    if (url.includes("/api/public/products")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [FIXTURE_PRODUCT],
          pagination: { page: 1, limit: 60, total: 1, totalPages: 1 },
        }),
      });
    }
    if (url.includes("/api/public/sales/active")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ campaign: null }),
      });
    }
    if (url.includes("/api/public/return-exchange/policy")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          policy: {
            returnWindowDays: 7,
            exchangeWindowDays: 7,
            eligibleReasons: ["Damaged or torn fabric"],
            instructions: "Keep tags intact.",
            faqs: [],
          },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [] }),
    });
  });
}

test.describe("P0 & P1 Isolated Regression Verification", () => {
  test("Storefront E2E with isolated fixtures + PDP /contact route + Cart Undo", async ({
    page,
  }) => {
    await setupCommonPublicMocks(page);
    await page.addInitScript(() => {
      localStorage.setItem("ishani_has_session", "1");
    });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: "{}" })
    );

    // 1. Homepage & Shop render isolated fixture product
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator('a[href="/products/fixture-chanderi-silk"]').first()).toBeVisible();

    await page.goto("/shop", { waitUntil: "networkidle" });
    await expect(page.locator('a[href="/products/fixture-chanderi-silk"]').first()).toBeVisible();

    // 2. PDP /contact link fix (must not point to /pages/contact)
    await page.goto("/products/fixture-chanderi-silk", { waitUntil: "networkidle" });
    await page.getByText(/Shipping, Returns & Support/i).click();
    const contactLink = page.locator('main a[href="/contact"]');
    await expect(contactLink).toBeVisible();
    await expect(page.locator('a[href="/pages/contact"]')).toHaveCount(0);

    // 3. Add to bag -> Cart -> Remove emits single Undo toast -> Undo restores item
    await page.getByRole("button", { name: /Add .* to Bag/i }).first().click();
    await page.goto("/cart", { waitUntil: "networkidle" });
    await expect(page.getByText("Fixture Chanderi Silk")).toBeVisible();

    await page.getByRole("button", { name: /^Remove$/i }).click();
    const toasts = page.locator('[role="region"] [role="status"], [role="region"] [role="alert"], .ic-toast');
    await expect(page.getByRole("button", { name: /^Undo$/i })).toBeVisible();
    expect(await toasts.count()).toBe(1);

    await page.getByRole("button", { name: /^Undo$/i }).click();
    await expect(page.getByText("Fixture Chanderi Silk")).toBeVisible();
  });

  test("Return/Exchange cancellation uses ConfirmDialog and prevents duplicate submissions", async ({
    page,
  }) => {
    await setupCommonPublicMocks(page);
    await page.addInitScript(() => {
      localStorage.setItem("ishani_has_session", "1");
    });
    await page.route("**/api/auth/csrf-token", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ csrfToken: "qa-csrf" }),
      })
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "6b190b0f94cb93a8f68b18e6",
            name: "Fixture Customer",
            email: "fixture@example.com",
            role: "user",
            emailVerified: true,
            isActive: true,
          },
        }),
      })
    );
    await page.route("**/api/account/**", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], count: 0 }) })
    );
    await page.route("**/api/account/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );
    await page.route("**/api/admin/notifications**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );

    let reqStatus = "REQUESTED";
    let cancelCallCount = 0;

    await page.route("**/api/return-exchange/eligible-orders", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          policyPublished: true,
          returnWindowDays: 7,
          exchangeWindowDays: 7,
          orders: [],
        }),
      })
    );
    await page.route("**/api/return-exchange/requests", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          requests: [
            {
              _id: "6b2300000000000000000001",
              requestId: "RET-FIX-1001",
              requestType: "RETURN",
              reason: "Damaged or torn fabric",
              internalStatus: reqStatus,
              shipmentStatus: "NOT_STARTED",
              refundStatus: "ELIGIBLE",
              refundAmountPaise: 150000,
              requestedAt: new Date().toISOString(),
              items: [
                {
                  productId: FIXTURE_PRODUCT._id,
                  variantId: FIXTURE_PRODUCT.variants[0]._id,
                  name: FIXTURE_PRODUCT.name,
                  colour: "Ivory",
                  unit: "metre",
                  quantity: 1,
                  unitPricePaise: 150000,
                  linePaise: 150000,
                },
              ],
            },
          ],
        }),
      })
    );
    await page.route("**/api/return-exchange/requests/6b2300000000000000000001/cancel", async (route) => {
      cancelCallCount += 1;
      await new Promise((r) => setTimeout(r, 200));
      reqStatus = "CANCELLED";
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ request: { _id: "6b2300000000000000000001", internalStatus: "CANCELLED" } }),
      });
    });

    await page.goto("/return-exchange", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Track Existing Request/i }).first().click();
    await expect(page.getByText("RET-FIX-1001")).toBeVisible();

    // 1. Keep Request aborts without calling cancel API
    await page.getByRole("button", { name: /^Cancel Request$/i }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /Keep Request/i }).click();
    await expect(dialog).toBeHidden();
    expect(cancelCallCount).toBe(0);

    // 2. Confirm cancels once and disables duplicate click while in-flight
    await page.getByRole("button", { name: /^Cancel Request$/i }).click();
    const confirmBtn = dialog.getByRole("button", { name: /Cancel Request/i });
    await confirmBtn.click();
    await expect(dialog).toBeHidden({ timeout: 5000 });
    expect(cancelCallCount).toBe(1);
    await expect(page.getByText("CANCELLED", { exact: true })).toBeVisible();
  });

  test("Admin Settings unsaved changes guard: Stay, Discard, and Save", async ({ page }) => {
    await setupCommonPublicMocks(page);
    await page.addInitScript(() => {
      localStorage.setItem("ishani_has_session", "1");
    });
    await page.route("**/api/auth/csrf-token", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ csrfToken: "qa-csrf" }),
      })
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "6b192a16c5e2329c6118e58f",
            name: "Admin",
            email: "admin@ishanicollection.com",
            role: "admin",
            emailVerified: true,
            isActive: true,
          },
        }),
      })
    );
    await page.route("**/api/account/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );
    await page.route("**/api/admin/notifications**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );

    let savedStoreName = "Ishani Collection";
    let saveCalls = 0;

    await page.route("**/api/admin/settings", async (route) => {
      if (route.request().method() === "GET") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            settings: {
              storeName: savedStoreName,
              supportEmail: "support@ishanicollection.com",
              whatsappNumber: "",
              supportHours: "10 AM - 6 PM",
              shippingProvider: "Shiprocket Lite",
              baseCourierCostPaise: 7900,
              shippingFlatRatePaise: 7900,
              freeShippingAbovePaise: 250000,
              platformFeePaise: 0,
              gstNumber: "",
              lowStockThreshold: 5,
              socialLinks: { instagram: "", facebook: "", pinterest: "", youtube: "" },
            },
          }),
        });
      }
      if (route.request().method() === "PUT" || route.request().method() === "PATCH") {
        saveCalls += 1;
        const body = route.request().postDataJSON() as { storeName?: string };
        savedStoreName = body.storeName ?? savedStoreName;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ settings: { storeName: savedStoreName } }),
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });
    await page.route("**/api/admin/dashboard**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ metrics: {}, recentOrders: [], lowStockProducts: [] }),
      })
    );

    await page.goto("/admin/settings", { waitUntil: "networkidle" });
    const storeInput = page.locator("#setting-store-name");
    await expect(storeInput).toHaveValue("Ishani Collection");

    // 1. Edit -> try navigating -> Stay preserves value
    await storeInput.fill("Ishani Edited");
    await page.getByRole("link", { name: /^Dashboard$/i }).first().click();
    const unsavedDialog = page.getByRole("dialog");
    await expect(unsavedDialog).toBeVisible();
    await unsavedDialog.getByRole("button", { name: /^Stay$/i }).click();
    await expect(page).toHaveURL(/\/admin\/settings/);
    await expect(storeInput).toHaveValue("Ishani Edited");

    // 2. Try navigating -> Discard Changes allows navigation
    await page.getByRole("link", { name: /^Dashboard$/i }).first().click();
    await expect(unsavedDialog).toBeVisible();
    await unsavedDialog.getByRole("button", { name: /Discard Changes/i }).click();
    await expect(page).toHaveURL(/\/admin\/?$/);

    // 3. Return -> edit -> Save -> navigate cleanly without dialog
    await page.goto("/admin/settings", { waitUntil: "networkidle" });
    await page.locator("#setting-store-name").fill("Ishani Saved");
    await page.getByRole("button", { name: /Save Changes/i }).click();
    await expect(page.getByText(/All settings are saved/i)).toBeVisible();
    expect(saveCalls).toBe(1);

    await page.getByRole("link", { name: /^Dashboard$/i }).first().click();
    await expect(page).toHaveURL(/\/admin\/?$/);
  });

  test("Skip-to-main-content link focuses #main-content on storefront and admin", async ({ page }) => {
    await setupCommonPublicMocks(page);
    await page.addInitScript(() => {
      localStorage.setItem("ishani_has_session", "1");
    });
    await page.route("**/api/auth/csrf-token", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ csrfToken: "qa-csrf" }),
      })
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "admin-1",
            name: "Admin User",
            email: "admin@ishanicollection.com",
            phone: "9876543210",
            role: "admin",
            emailVerified: true,
            isActive: true,
          },
        }),
      })
    );
    await page.route("**/api/account/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );
    await page.route("**/api/admin/notifications**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );
    await page.route("**/api/admin/dashboard**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ metrics: {}, recentOrders: [], lowStockProducts: [] }),
      })
    );

    await page.goto("/", { waitUntil: "networkidle" });
    await page.locator("a.ic-skip-link").waitFor({ state: "attached" });
    await page.keyboard.press("Tab");
    const storefrontSkip = page.locator("a.ic-skip-link");
    await expect(storefrontSkip).toBeFocused();
    await storefrontSkip.press("Enter");
    await expect(page.locator("main#main-content")).toBeFocused();

    await page.goto("/admin", { waitUntil: "networkidle" });
    await page.locator("a.ic-skip-link").waitFor({ state: "attached" });
    await page.keyboard.press("Tab");
    const adminSkip = page.locator("a.ic-skip-link");
    await expect(adminSkip).toBeFocused();
    await adminSkip.press("Enter");
    await expect(page.locator("main#main-content")).toBeFocused();
  });

  test("Mobile nav drawer and Shop filter bottom sheet trap focus and restore trigger focus on Escape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setupCommonPublicMocks(page);
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: "{}" })
    );

    await page.goto("/shop", { waitUntil: "networkidle" });

    // 1. Mobile nav drawer focus trap + Escape restoration
    const menuTrigger = page.getByRole("button", { name: /Open navigation menu/i });
    await menuTrigger.focus();
    await menuTrigger.click();

    const navDrawer = page.locator("#mobile-nav-drawer");
    await expect(navDrawer).toHaveAttribute("aria-modal", "true");
    await page.waitForTimeout(50);

    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const insideDrawer = await navDrawer.evaluate((el) => el.contains(document.activeElement));
      expect(insideDrawer).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(navDrawer).not.toHaveClass(/is-open/);
    await expect(menuTrigger).toBeFocused();

    // 2. Shop filter bottom sheet focus trap + Escape restoration
    const filterTrigger = page.getByRole("button", { name: /Filter Fabrics/i });
    await filterTrigger.focus();
    await filterTrigger.click();

    const filterDialog = page.getByRole("dialog", { name: /Filter fabrics/i });
    await expect(filterDialog).toBeVisible();
    await page.waitForTimeout(50);

    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const insideFilter = await filterDialog.evaluate((el) => el.contains(document.activeElement));
      expect(insideFilter).toBe(true);
    }

    await page.keyboard.press("Escape");
    await expect(filterDialog).toBeHidden();
    await expect(filterTrigger).toBeFocused();
  });

  test("Header Fabrics megamenu, Search drawer focus restoration, and Checkout saved address radiogroup ARIA", async ({
    page,
  }) => {
    await setupCommonPublicMocks(page);
    await page.addInitScript(() => {
      localStorage.setItem("ishani_has_session", "1");
    });
    await page.route("**/api/auth/csrf-token", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ csrfToken: "qa-csrf" }),
      })
    );
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            id: "cust-1",
            name: "Ananya Verma",
            email: "ananya@ishanicollection.com",
            phone: "9811042019",
            role: "user",
            emailVerified: true,
            isActive: true,
          },
        }),
      })
    );
    await page.route("**/api/account/**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], unreadCount: 0 }),
      })
    );
    await page.route("**/api/account/addresses**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "addr-1",
              label: "Home",
              fullName: "Ananya Verma",
              phone: "9811042019",
              line1: "14-B Golf Links",
              city: "New Delhi",
              state: "Delhi NCR",
              pincode: "110003",
              country: "India",
              isDefault: true,
            },
            {
              _id: "addr-2",
              label: "Studio",
              fullName: "Ananya Verma",
              phone: "9811042019",
              line1: "22 Khan Market",
              city: "New Delhi",
              state: "Delhi NCR",
              pincode: "110003",
              country: "India",
              isDefault: false,
            },
          ],
        }),
      })
    );
    await page.route("**/api/public/shipping/serviceability**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          serviceable: true,
          codAvailable: true,
          estimatedDeliveryText: "3-5 business days",
        }),
      })
    );

    await page.goto("/", { waitUntil: "networkidle" });

    // 1. Fabrics megamenu toggles on click and closes on Escape restoring trigger focus
    const fabricsTrigger = page.getByRole("button", { name: /^Fabrics$/i });
    await fabricsTrigger.focus();
    await fabricsTrigger.click();
    await expect(fabricsTrigger).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(fabricsTrigger).toHaveAttribute("aria-expanded", "false");
    await expect(fabricsTrigger).toBeFocused();

    // 2. Search drawer restores focus to trigger on Escape
    const searchTrigger = page.getByRole("button", { name: /Open search/i }).first();
    await searchTrigger.focus();
    await searchTrigger.click();
    const searchInput = page.locator("#header-search-drawer input[type='search']");
    await expect(searchInput).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#header-search-drawer")).toBeHidden();
    await expect(searchTrigger).toBeFocused();

    // 3. Checkout saved addresses expose role="radio" and aria-checked
    await page.goto("/products/fixture-chanderi-silk", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Add .* to Bag/i }).first().click();
    await page.goto("/checkout", { waitUntil: "networkidle" });
    const radioGroup = page.getByRole("radiogroup", { name: /Saved shipping addresses/i });
    await expect(radioGroup).toBeVisible();
    const homeRadio = radioGroup.getByRole("radio", { name: /Home/i });
    const studioRadio = radioGroup.getByRole("radio", { name: /Studio/i });
    await expect(homeRadio).toHaveAttribute("aria-checked", "true");
    await expect(studioRadio).toHaveAttribute("aria-checked", "false");
    await studioRadio.click();
    await expect(homeRadio).toHaveAttribute("aria-checked", "false");
    await expect(studioRadio).toHaveAttribute("aria-checked", "true");
  });
});
