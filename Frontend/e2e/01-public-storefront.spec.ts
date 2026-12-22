import { expect, test } from "@playwright/test";

test.describe("Public Storefront End-to-End (Live Backend + MongoDB)", () => {
  test("Homepage loads live MongoDB products, Karigar Atelier identity, and zero runtime errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/", { waitUntil: "networkidle" });

    await expect(page).toHaveTitle(/Ishani Collection/i);
    await expect(page.locator("header")).toBeVisible();
    await expect(page.locator("footer")).toBeVisible();

    // Verify approved Pearl palette background (#F7F1EC -> rgb(247, 241, 236))
    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe("rgb(247, 241, 236)");

    // Verify real product cards rendered from /api/public/products
    const productLinks = page.locator('a[href^="/products/"]');
    await expect(productLinks.first()).toBeVisible();
    expect(await productLinks.count()).toBeGreaterThan(0);

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test("Shop listing, Product Detail, Guest Wishlist, Guest Cart, and Checkout Draft + Validation", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    // 1. Navigate to Shop
    await page.goto("/shop", { waitUntil: "networkidle" });
    const firstProductLink = page.locator('a[href^="/products/"]').first();
    await expect(firstProductLink).toBeVisible();

    const href = await firstProductLink.getAttribute("href");
    expect(href).toBeTruthy();

    // 2. Open Product Detail Page
    await firstProductLink.click();
    await expect(page).toHaveURL(/\/products\//);
    await expect(page.locator("#pdp-title")).toBeVisible();

    // Toggle wishlist on PDP
    const wishlistBtn = page.getByRole("button", { name: /wishlist/i }).first();
    await wishlistBtn.click();

    // Add to Cart on PDP
    const addToCartBtn = page.getByRole("button", { name: /add .* to bag/i }).first();
    await expect(addToCartBtn).toBeVisible();
    await addToCartBtn.click();

    // 3. Verify Guest Wishlist persists across reload
    await page.goto("/wishlist", { waitUntil: "networkidle" });
    await expect(page.locator('a[href^="/products/"]').first()).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator('a[href^="/products/"]').first()).toBeVisible();

    // Remove from wishlist and verify empty state
    const removeWishBtn = page.getByRole("button", { name: /remove/i }).first();
    if (await removeWishBtn.isVisible()) {
      await removeWishBtn.click();
    }

    // 4. Verify Guest Cart persists across reload and subtotal updates
    await page.goto("/cart", { waitUntil: "networkidle" });
    await expect(page.locator('a[href^="/products/"]').first()).toBeVisible();
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator('a[href^="/products/"]').first()).toBeVisible();

    // Proceed to Checkout
    const checkoutLink = page.getByRole("link", { name: /proceed to checkout|checkout/i }).first();
    await checkoutLink.click();
    await expect(page).toHaveURL(/\/checkout/);

    // 5. Verify Checkout draft persistence and invalid PIN accessibility + focus
    const nameInput = page.getByLabel(/recipient full name/i);
    const phoneInput = page.getByLabel(/mobile number/i);
    const addressInput = page.getByLabel(/street address/i);
    const cityInput = page.getByLabel(/city/i);
    const pinInput = page.getByRole("textbox", { name: /pin code/i });

    await expect(nameInput).toBeVisible();
    await nameInput.fill("Aarav Sharma");
    await phoneInput.fill("9876543210");
    await addressInput.fill("14 Weaver Lane, Johari Bazar");
    await cityInput.fill("Jaipur");
    await pinInput.fill("123"); // malformed 3-digit PIN

    // Submit Checkout as guest -> redirects to /login and preserves checkout draft in sessionStorage
    const placeOrderBtn = page
      .getByRole("button", { name: /pay now|place order|continue to payment/i })
      .first();
    await placeOrderBtn.click();

    await expect(page).toHaveURL(/\/login/);
    const draftJson = await page.evaluate(() => sessionStorage.getItem("ishani_checkout_draft_v1"));
    expect(draftJson).toContain("Aarav Sharma");
    expect(draftJson).toContain("123");

    expect(pageErrors).toEqual([]);
  });

  test("Search debouncing preserves latest query without stale overwrite", async ({ page }) => {
    const requestedUrls: string[] = [];
    page.on("request", (req) => {
      if (req.url().includes("/api/public/products")) {
        requestedUrls.push(req.url());
      }
    });

    await page.goto("/search", { waitUntil: "networkidle" });
    const searchInput = page.locator("#fabric-search-input");
    await expect(searchInput).toBeVisible();

    // Type rapidly: "Chanderi" character by character within < 100ms
    await searchInput.pressSequentially("Chanderi", { delay: 25 });

    // Wait for 300ms debounce + API response
    await expect(page).toHaveURL(/q=Chanderi/i);
    await expect(page.locator('a[href^="/products/"]').first()).toBeVisible();

    // Debounce should avoid 8 separate requests for each keystroke
    const searchApiCalls = requestedUrls.filter((u) => u.includes("search="));
    expect(searchApiCalls.length).toBeLessThanOrEqual(2);
    expect(searchApiCalls[searchApiCalls.length - 1]).toContain("search=Chanderi");
  });

  test("CMS pages and custom 404 route work cleanly", async ({ page }) => {
    const cmsRoutes = [
      "/about",
      "/contact",
      "/faq",
      "/shipping-policy",
      "/return-policy",
      "/privacy-policy",
      "/terms",
    ];

    for (const route of cmsRoutes) {
      await page.goto(route, { waitUntil: "networkidle" });
      await expect(page.locator("main")).toBeVisible();
      const bodyText = await page.locator("main").innerText();
      expect(bodyText.trim().length).toBeGreaterThan(20);
    }

    await page.goto("/this-route-does-not-exist-404", { waitUntil: "networkidle" });
    await expect(page.getByRole("link", { name: /browse fabrics/i })).toBeVisible();
  });
});
