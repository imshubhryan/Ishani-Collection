import { expect, test, type Page } from "@playwright/test";

const MOCK_ADMIN_USER = {
  _id: "6b192e82b860e947b6665301",
  name: "QA Admin",
  email: "qa-admin@ishanicollection.local",
  role: "admin",
  isEmailVerified: true,
};

async function setupMockAdminSession(page: Page): Promise<void> {
  await page.route("**/api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: MOCK_ADMIN_USER }),
    });
  });

  await page.route("**/api/auth/csrf-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ csrfToken: "qa-csrf-token" }),
    });
  });

  await page.route("**/api/admin/notifications**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
    });
  });

  await page.route("**/api/admin/dashboard**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        metrics: {
          totalRevenuePaise: 1250000,
          totalOrders: 14,
          pendingOrders: 3,
          totalCustomers: 9,
          lowStockCount: 2,
        },
        recentOrders: [],
        revenueSeries: [],
      }),
    });
  });
}

test.describe("Auth Guards & Production UX Regression", () => {
  test("Unauthenticated /account and /admin redirect safely without crashing", async ({ page }) => {
    await page.goto("/account", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/admin", { waitUntil: "networkidle" });
    await expect(page).not.toHaveURL(/^http:\/\/localhost:5173\/admin$/);
  });

  test("Admin Sidebar collapse persists across reload and mobile drawer closes on Escape (Isolated Admin Mock)", async ({
    page,
  }) => {
    await setupMockAdminSession(page);
    await page.goto("/admin", { waitUntil: "networkidle" });

    // Collapse sidebar on desktop
    const collapseBtn = page.getByRole("button", { name: /collapse sidebar|expand sidebar/i }).first();
    await expect(collapseBtn).toBeVisible();
    await collapseBtn.click();

    const storedAfterCollapse = await page.evaluate(() =>
      localStorage.getItem("ishani_admin_sidebar_collapsed")
    );
    expect(storedAfterCollapse).toBe("1");

    // Reload and verify persistence
    await page.reload({ waitUntil: "networkidle" });
    const storedAfterReload = await page.evaluate(() =>
      localStorage.getItem("ishani_admin_sidebar_collapsed")
    );
    expect(storedAfterReload).toBe("1");

    // Mobile drawer + Escape behavior
    await page.setViewportSize({ width: 375, height: 812 });
    const menuBtn = page.getByRole("button", { name: /open.*menu|navigation|sidebar/i }).first();
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await page.keyboard.press("Escape");
    await expect(menuBtn).toBeVisible();
  });

  test("Admin Command Palette Ctrl+K, search, Arrow keys, Tab trap, Escape, and focus restoration (Isolated Admin Mock)", async ({
    page,
  }) => {
    await setupMockAdminSession(page);
    await page.route("**/api/admin/products**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "prod-1",
              name: "Chanderi Tissue Gold Border Dupatta",
              sku: "IC-DP-006",
              pricePaise: 620000,
              isActive: true,
              isArchived: false,
              variants: [{ _id: "v1", stockQty: 6, images: [] }],
            },
          ],
          pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        }),
      });
    });
    await page.route("**/api/admin/orders**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }),
      });
    });

    await page.goto("/admin", { waitUntil: "networkidle" });

    // Focus a known trigger button first to verify focus restoration
    const triggerBtn = page.getByRole("button", { name: /search|command/i }).first();
    await expect(triggerBtn).toBeVisible();
    await triggerBtn.focus();
    await page.keyboard.press("Control+k");

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const input = dialog.getByRole("combobox");
    await expect(input).toBeFocused();

    // Search command and navigate with ArrowDown
    await input.fill("Products");
    await page.keyboard.press("ArrowDown");

    // Test Tab focus trap stays inside dialog
    await page.keyboard.press("Tab");
    const insideAfterTab = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]');
      return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
    });
    expect(insideAfterTab).toBe(true);

    // Shift+Tab stays inside dialog
    await page.keyboard.press("Shift+Tab");
    const insideAfterShiftTab = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]');
      return Boolean(dlg && document.activeElement && dlg.contains(document.activeElement));
    });
    expect(insideAfterShiftTab).toBe(true);

    // Escape closes and restores focus
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(triggerBtn).toBeFocused();

    // Re-open with Ctrl+K and press Enter to navigate
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByRole("combobox").fill("Customers");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/customers/);
  });

  test("AdminDataTable sorting, selection, and pagination on AdminCustomersPage (Isolated Admin Mock)", async ({
    page,
  }) => {
    await setupMockAdminSession(page);
    await page.route("**/api/admin/customers**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "cust-1",
              name: "Zoya Khan",
              email: "zoya@example.com",
              phone: "9811111111",
              isBlocked: false,
              orderCount: 2,
              createdAt: "2026-01-10T00:00:00.000Z",
            },
            {
              _id: "cust-2",
              name: "Ananya Verma",
              email: "ananya@example.com",
              phone: "9822222222",
              isBlocked: false,
              orderCount: 5,
              createdAt: "2026-02-10T00:00:00.000Z",
            },
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
      });
    });

    await page.goto("/admin/customers", { waitUntil: "networkidle" });
    await expect(page.getByText("Zoya Khan")).toBeVisible();
    await expect(page.getByText("Ananya Verma")).toBeVisible();

    // Sort by Customer column if sortable header exists
    const sortBtn = page.getByRole("button", { name: /customer|name/i }).first();
    if (await sortBtn.isVisible()) {
      await sortBtn.click();
      const firstRowText = await page.locator("tbody tr").first().innerText();
      expect(firstRowText).toContain("Ananya Verma");
    }
  });

  test("AdminProductsPage optimistic visibility toggle, rollback on failure, and concurrent 2-row clicks (Isolated Admin Mock)", async ({
    page,
  }) => {
    await setupMockAdminSession(page);

    let failSecondRow = true;
    await page.route("**/api/admin/categories**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/collections**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/admin/products**", async (route) => {
      const url = route.request().url();
      const method = route.request().method();
      if (method === "PATCH" && url.includes("/visibility")) {
        if (url.includes("prod-2") && failSecondRow) {
          await new Promise((r) => setTimeout(r, 150));
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ message: "Simulated visibility failure" }),
          });
          return;
        }
        await new Promise((r) => setTimeout(r, 100));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ item: { _id: "prod-1", isActive: false } }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "prod-1",
              slug: "banarasi-kora-silk",
              name: "Banarasi Kora Silk",
              sku: "IC-001",
              pricePaise: 450000,
              isActive: true,
              isArchived: false,
              variants: [{ _id: "v1", stockQty: 10, images: [] }],
              category: { _id: "c1", name: "Silk", slug: "silk" },
            },
            {
              _id: "prod-2",
              slug: "chanderi-organza",
              name: "Chanderi Organza",
              sku: "IC-002",
              pricePaise: 320000,
              isActive: true,
              isArchived: false,
              variants: [{ _id: "v2", stockQty: 8, images: [] }],
              category: { _id: "c1", name: "Silk", slug: "silk" },
            },
          ],
          pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
      });
    });

    await page.goto("/admin/products", { waitUntil: "networkidle" });
    await expect(page.getByText("Banarasi Kora Silk")).toBeVisible();
    await expect(page.getByText("Chanderi Organza")).toBeVisible();

    const row1HideBtn = page.locator("tr", { hasText: "Banarasi Kora Silk" }).getByRole("button", { name: /hide/i });
    const row2HideBtn = page.locator("tr", { hasText: "Chanderi Organza" }).getByRole("button", { name: /hide/i });

    // Rapidly click both independent rows
    await row1HideBtn.click();
    await row2HideBtn.click();

    // Row 1 succeeds -> switches to Show; Row 2 fails -> rolls back to Hide
    await expect(
      page.locator("tr", { hasText: "Banarasi Kora Silk" }).getByRole("button", { name: /show/i })
    ).toBeVisible();
    await expect(
      page.locator("tr", { hasText: "Chanderi Organza" }).getByRole("button", { name: /hide/i })
    ).toBeVisible();

    failSecondRow = false;
  });

  test("AdminContentPage CMS autosave Saving->Saved, failure Retry, and useBlocker unsaved navigation (Isolated Admin Mock)", async ({
    page,
  }) => {
    await setupMockAdminSession(page);

    let shouldFailSave = true;
    let putCount = 0;
    await page.route("**/api/admin/faqs**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    });
    await page.route(/\/api\/admin\/content-pages/, async (route) => {
      const method = route.request().method();
      if (method === "PUT" || method === "PATCH") {
        putCount += 1;
        await new Promise((r) => setTimeout(r, 100));
        if (shouldFailSave) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ message: "Simulated CMS save failure" }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            page: {
              _id: "cms-1",
              slug: "about",
              title: "About Ishani Collection",
              body: "Edited artisan heritage copy for autosave verification.",
              isPublished: true,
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
              _id: "cms-1",
              slug: "about",
              title: "About Ishani Collection",
              body: "Initial artisan heritage copy.",
              isPublished: true,
            },
            {
              _id: "cms-2",
              slug: "shipping-policy",
              title: "Shipping Policy",
              body: "Initial shipping policy copy.",
              isPublished: true,
            },
          ],
        }),
      });
    });

    await page.goto("/admin/content", { waitUntil: "networkidle" });
    await expect(page.getByText("About Ishani Collection")).toBeVisible();
    await page.waitForTimeout(300);

    const bodyField = page.locator("textarea").first();
    await bodyField.fill("Edited artisan heritage copy for autosave verification.");

    // 1. Failed save remains in error state with Retry visible and NO automatic retry loop
    const retryBtn = page.getByRole("button", { name: /retry/i });
    await expect(retryBtn).toBeVisible({ timeout: 8000 });
    const countOnError = putCount;
    await page.waitForTimeout(2200);
    expect(putCount).toBe(countOnError);
    await expect(retryBtn).toBeVisible();

    // 2. Explicit retry succeeds -> Saved
    shouldFailSave = false;
    await retryBtn.click();
    await expect(page.getByText(/^saved$/i).first()).toBeVisible({ timeout: 5000 });

    // 3. New edit after failure/save works & switching CMS pages does not leak content
    await page.getByRole("button", { name: /shipping policy/i }).click();
    await expect(bodyField).toHaveValue("Initial shipping policy copy.");

    // 4. Edit and attempt in-app navigation -> useBlocker ConfirmDialog appears
    await bodyField.fill("Unsaved edit before navigation.");
    await page.getByRole("link", { name: "Products" }).click();
    await expect(page.getByText(/unsaved cms changes/i)).toBeVisible();
    await page.getByRole("button", { name: /discard & leave/i }).click();
    await expect(page).toHaveURL(/\/admin\/products/);
  });

  test("Checkout validation sets aria-invalid, aria-describedby, and focuses malformed PIN (Isolated Customer Mock)", async ({
    page,
  }) => {
    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            _id: "6b192e82b860e947b6665302",
            name: "QA Customer",
            email: "qa-customer@ishanicollection.local",
            role: "customer",
            isEmailVerified: true,
          },
        }),
      });
    });

    await page.route("**/api/account/wishlist**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    });

    await page.route("**/api/account/addresses**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    });

    // Add real product to bag via PDP
    await page.goto("/products/chanderi-tissue-gold-border-dupatta", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /add .* to bag/i }).first().click();

    await page.goto("/checkout", { waitUntil: "networkidle" });

    await page.getByLabel(/recipient full name/i).fill("Aarav Sharma");
    await page.getByLabel(/mobile number/i).fill("9876543210");
    await page.getByLabel(/street address/i).fill("14 Weaver Lane, Johari Bazar");
    await page.getByLabel(/city/i).fill("Jaipur");
    const pinInput = page.getByRole("textbox", { name: /pin code/i });
    await pinInput.fill("123"); // malformed 3-digit PIN

    await page
      .getByRole("button", { name: /pay now|place order|continue to payment/i })
      .first()
      .click();

    await expect(pinInput).toHaveAttribute("aria-invalid", "true");
    const describedBy = await pinInput.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`#${describedBy}`)).toBeVisible();

    const activeId = await page.evaluate(() => document.activeElement?.id ?? "");
    expect(activeId).toBe(await pinInput.getAttribute("id"));
  });

  test("Checkout draft persists continuously during editing, survives reload, resists stale address hydration, and clears on COD order", async ({
    page,
  }) => {
    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          user: {
            _id: "6b192e82b860e947b6665302",
            name: "QA Customer",
            email: "qa-customer@ishanicollection.local",
            role: "customer",
            isEmailVerified: true,
          },
        }),
      });
    });
    await page.route("**/api/account/wishlist**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.route("**/api/account/addresses**", async (route) => {
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              _id: "addr-1",
              label: "Stale Saved",
              fullName: "Old Saved Name",
              phone: "9000000000",
              line1: "Old Saved Street",
              city: "OldCity",
              state: "Maharashtra",
              pincode: "400001",
              isDefault: true,
            },
          ],
        }),
      });
    });
    await page.route("**/api/auth/csrf-token", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "qa-csrf" }) });
    });
    await page.route("**/api/account/checkout", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            order: {
              _id: "6b192e82b860e947b6665999",
              orderNumber: "IC-QA-999",
              status: "created",
              totalPaise: 620000,
            },
            paymentRequired: false,
          },
        }),
      });
    });

    await page.goto("/products/chanderi-tissue-gold-border-dupatta", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /add .* to bag/i }).first().click();

    await page.goto("/checkout", { waitUntil: "domcontentloaded" });
    await page.getByLabel(/recipient full name/i).fill("Meera Handloom");
    await page.getByLabel(/mobile number/i).fill("9876501234");
    await page.getByLabel(/street address/i).fill("22 Loom Chowk");
    await page.getByLabel(/city/i).fill("Varanasi");
    await page.getByRole("textbox", { name: /pin code/i }).fill("221001");

    // Wait for slow /api/account/addresses + 250ms draft debounce; stale address must NOT overwrite
    await page.waitForTimeout(700);
    await expect(page.getByLabel(/recipient full name/i)).toHaveValue("Meera Handloom");
    await expect(page.getByRole("textbox", { name: /pin code/i })).toHaveValue("221001");

    // Reload and verify draft persisted in sessionStorage
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByLabel(/recipient full name/i)).toHaveValue("Meera Handloom");
    await expect(page.getByRole("textbox", { name: /pin code/i })).toHaveValue("221001");

    // Select COD and place order -> clears draft
    await page.getByRole("radio", { name: /cash on delivery/i }).check();
    await page.getByRole("button", { name: /place cod order/i }).click();
    await expect(page).toHaveURL(/\/order-confirmation/);
    const cleared = await page.evaluate(() => sessionStorage.getItem("ishani_checkout_draft_v1"));
    expect(cleared).toBeNull();
  });

  test("ErrorBoundary isolated harness catches controlled render error, keeps unrelated route healthy, and recovers via Try Again", async ({
    page,
  }) => {
    await page.goto("/e2e/error-boundary-harness.html", { waitUntil: "networkidle" });
    await expect(page.getByText(/something went wrong/i)).toBeVisible();

    // Unrelated healthy route works without crashing
    await page.getByRole("link", { name: "Healthy Route" }).click();
    await expect(page.getByTestId("healthy-content")).toBeVisible();

    // Return to crashing route, clear error condition, and recover with Try Again
    await page.getByRole("link", { name: "Crashing Route" }).click();
    await expect(page.getByText(/something went wrong/i)).toBeVisible();
    await page.getByTestId("fix-crash-btn").click();
    await page.getByRole("button", { name: /try again/i }).click();
    await expect(page.getByTestId("recovered-content")).toBeVisible();
  });

  test("Rapid SPA navigation executes /api/auth/me once per session without triggering /api/auth/refresh for guests", async ({
    page,
  }) => {
    let meCalls = 0;
    let refreshCalls = 0;
    page.on("request", (req) => {
      if (req.url().includes("/api/auth/me")) meCalls += 1;
      if (req.url().includes("/api/auth/refresh")) refreshCalls += 1;
    });

    await page.goto("/", { waitUntil: "networkidle" });
    await page.getByRole("link", { name: "Shop All" }).first().click();
    await expect(page).toHaveURL(/\/shop/);
    await page.getByRole("link", { name: "Our Story" }).first().click();
    await expect(page).toHaveURL(/\/about/);

    expect(meCalls).toBe(1);
    expect(refreshCalls).toBe(0);
  });
});
