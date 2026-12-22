import { expect, test } from "@playwright/test";

const ADMIN_EMAIL = "live-sync-admin@ishanicollection.local";
const CUSTOMER_EMAIL = "live-sync-customer@ishanicollection.local";
const TEST_PASSWORD = "LiveSyncTest!2026";
const PRODUCT_SLUG = "live-sync-test-silk-chanderi";

test.describe("Live Full-Stack Admin-to-Storefront Sync", () => {
  test.skip(
    !process.env.LIVE_FULLSTACK_BACKEND,
    "Requires LIVE_FULLSTACK_BACKEND=1 with live local backend, MongoDB, and Redis"
  );

  test("Admin product price update syncs to open authenticated customer PDP and Cart via Socket.IO without reload", async ({
    browser,
  }) => {
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];

    const customerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    const customerPdp = await customerCtx.newPage();
    const customerCart = await customerCtx.newPage();
    const adminPage = await adminCtx.newPage();

    // 1. Authenticate customer via real /login UI
    await customerPdp.goto("/login");
    await customerPdp.locator('input[type="email"]').fill(CUSTOMER_EMAIL);
    await customerPdp.locator('input[type="password"]').fill(TEST_PASSWORD);
    await customerPdp.getByRole("button", { name: /sign in|log in/i }).click();
    await customerPdp.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15_000 });

    // Record console errors and failed requests once authenticated
    for (const p of [customerPdp, customerCart]) {
      p.on("console", (msg) => {
        if (msg.type() === "error") {
          consoleErrors.push(msg.text());
        }
      });
      p.on("requestfailed", (req) => {
        const reason = req.failure()?.errorText ?? "failed";
        if (reason !== "net::ERR_ABORTED") {
          failedRequests.push(`${req.method()} ${req.url()} (${reason})`);
        }
      });
    }

    // Open PDP and add 1 pc to bag (wait for Socket.IO websocket connection)
    const wsPromise = customerPdp.waitForEvent("websocket", (ws) =>
      ws.url().includes("/socket.io")
    );
    customerPdp.on("websocket", (ws) => {
      ws.on("framereceived", (f) => {
        if (String(f.payload).includes("storefront")) {
          console.log("[WS_PDP_IN]", String(f.payload));
        }
      });
    });
    await customerPdp.goto(`/products/${PRODUCT_SLUG}`);
    await wsPromise;
    await expect(customerPdp.locator(".ic-price-current", { hasText: "₹1,500" }).first()).toBeVisible({
      timeout: 15_000,
    });
    await customerPdp.getByRole("button", { name: /Add .* to Bag/i }).first().click();

    // Open Cart in second tab within the same authenticated customer session
    await customerCart.goto("/cart");
    await expect(customerCart.getByText("Live Sync Test Silk")).toBeVisible({ timeout: 15_000 });
    await expect(customerCart.getByText("₹1,500").first()).toBeVisible();

    // Track that neither customer tab performs a full-page reload
    let pdpReloaded = false;
    let cartReloaded = false;
    customerPdp.on("load", () => {
      pdpReloaded = true;
    });
    customerCart.on("load", () => {
      cartReloaded = true;
    });

    // 2. Authenticate admin in separate browser context and update product price via real Admin UI
    await adminPage.goto("/login");
    await adminPage.locator('input[type="email"]').fill(ADMIN_EMAIL);
    await adminPage.locator('input[type="password"]').fill(TEST_PASSWORD);
    await adminPage.getByRole("button", { name: /sign in|log in/i }).click();
    await adminPage.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15_000 });

    await adminPage.goto("/admin/products");
    await expect(adminPage.getByText("Live Sync Test Silk")).toBeVisible({ timeout: 15_000 });
    await adminPage.locator("tr", { hasText: "Live Sync Test Silk" }).getByRole("link", { name: /edit/i }).click();
    await adminPage.waitForURL(/\/admin\/products\/.*\/edit/, { timeout: 15_000 });

    const priceInput = adminPage.locator("#pf-price");
    await expect(priceInput).toBeVisible();
    await priceInput.fill("1850");
    await Promise.all([
      customerPdp.waitForLoadState("networkidle"),
      customerCart.waitForLoadState("networkidle"),
    ]);
    const patchPromise = adminPage.waitForResponse(
      (r) => r.url().includes("/api/admin/products/") && r.request().method() === "PATCH"
    );
    await adminPage.getByRole("button", { name: "Save Product Changes" }).click();
    const patchRes = await patchPromise;
    expect(patchRes.status()).toBe(200);

    // 3. Verify both open customer tabs update automatically without reload
    await expect(customerPdp.locator(".ic-price-current", { hasText: "₹1,850" }).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(customerCart.getByText("₹1,850").first()).toBeVisible({ timeout: 15_000 });
    expect(pdpReloaded).toBe(false);
    expect(cartReloaded).toBe(false);

    // 4. Verify Cart quantity (1) and Checkout state remain intact
    await customerCart.getByRole("link", { name: /proceed to checkout/i }).click();
    await customerCart.waitForURL(/\/checkout/, { timeout: 15_000 });
    await expect(customerCart.getByText("Live Sync Test Silk")).toBeVisible();
    await expect(customerCart.getByText("₹1,850").first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(failedRequests).toEqual([]);

    await customerCtx.close();
    await adminCtx.close();
  });
});
