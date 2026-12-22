import { expect, test } from "@playwright/test";

test.describe("Live Browser Audit: Indian PIN Code Auto-Detection & Shiprocket Fallback", () => {
  test("Verifies live 110045, 400001, 560001 lookups, locality selection, editable district, and manual fallback", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Add a real product from live /shop and open /checkout
    await page.goto("/shop", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Add to Bag/i }).first().click();
    await page.locator('a[href="/cart"]').first().click();
    await page.getByRole("link", { name: /Checkout/i }).first().click();
    await expect(page).toHaveURL(/\/checkout/);

    // 2. Live PIN 110045 -> India Post fails TLS -> automatic Shiprocket fallback
    const res110045Promise = page.waitForResponse(
      (r) => r.url().includes("/api/public/pincode/110045") && r.request().method() === "GET"
    );
    await page.locator("#checkout-pincode").fill("110045");
    const res110045 = await res110045Promise;
    expect(res110045.status()).toBe(200);
    const json110045 = (await res110045.json()) as {
      provider: string;
      city: string;
      district: string | null;
      state: string;
      multiplePostOffices: boolean;
      suggestedLocality: string | null;
      postOffices: Array<{ name: string }>;
    };
    expect(json110045.provider).toBe("Shiprocket");
    expect(json110045.district).toBeNull();
    expect(json110045.multiplePostOffices).toBe(true);
    expect(json110045.suggestedLocality).toBeNull();

    await expect(page.locator("#checkout-city")).toHaveValue("South West Delhi");
    await expect(page.locator("#checkout-state")).toHaveValue("Delhi");
    await expect(page.locator("#checkout-district")).toHaveValue("");
    await expect(page.locator("#checkout-post-office")).toHaveValue("");

    // District remains editable when provider returns null
    await page.locator("#checkout-district").fill("South West Delhi");
    await expect(page.locator("#checkout-district")).toHaveValue("South West Delhi");

    // 3. Change PIN to 400001 -> refreshes city/state and clears locality selection
    const res400001Promise = page.waitForResponse(
      (r) => r.url().includes("/api/public/pincode/400001") && r.request().method() === "GET"
    );
    await page.locator("#checkout-pincode").fill("400001");
    const res400001 = await res400001Promise;
    expect(res400001.status()).toBe(200);
    await expect(page.locator("#checkout-city")).toHaveValue("Mumbai");
    await expect(page.locator("#checkout-state")).toHaveValue("Maharashtra");
    await expect(page.locator("#checkout-post-office")).toHaveValue("");

    // 4. Change PIN to 560001 -> refreshes to Bangalore / Karnataka and allows explicit locality pick
    const res560001Promise = page.waitForResponse(
      (r) => r.url().includes("/api/public/pincode/560001") && r.request().method() === "GET"
    );
    await page.locator("#checkout-pincode").fill("560001");
    const res560001 = await res560001Promise;
    expect(res560001.status()).toBe(200);
    await expect(page.locator("#checkout-city")).toHaveValue("Bangalore");
    await expect(page.locator("#checkout-state")).toHaveValue("Karnataka");
    await expect(page.locator("#checkout-post-office")).toHaveValue("");

    await page.locator("#checkout-post-office").selectOption("Vasanthanagar");
    await expect(page.locator("#checkout-locality")).toHaveValue("Vasanthanagar");

    // Live Shiprocket serviceability check also succeeded independently
    await expect(page.getByText(/Deliverable to 560001/i)).toBeVisible();

    // 5. Simulate both-provider failure (503) for synthetic PIN 999888 -> manual fallback works
    await page.route("**/api/public/pincode/999888", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          message: "Postal PIN lookup service is temporarily unavailable. You can enter city, district, and state manually.",
        }),
      });
    });
    await page.locator("#checkout-pincode").fill("999888");
    await expect(page.locator(".ic-alert-error").getByText(/temporarily unavailable/i)).toBeVisible();
    await page.locator("#checkout-city").fill("Jaipur");
    await page.locator("#checkout-district").fill("Jaipur");
    await page.locator("#checkout-state").fill("Rajasthan");
    await expect(page.locator("#checkout-city")).toHaveValue("Jaipur");
    await expect(page.locator("#checkout-district")).toHaveValue("Jaipur");
    await expect(page.locator("#checkout-state")).toHaveValue("Rajasthan");
  });
});
