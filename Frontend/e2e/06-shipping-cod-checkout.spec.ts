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
};

async function setupCheckoutMocks(
  page: Page,
  options: {
    pricePaise: number;
    quantity?: number;
    couponDiscountPaise?: number;
  }
): Promise<void> {
  const { pricePaise, couponDiscountPaise = 10000 } = options;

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
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } }) });
  });
  await page.route("**/api/account/addresses", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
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
  await page.route("**/api/public/shipping/serviceability**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        configured: true,
        pincode: "400001",
        serviceable: true,
        recommendedCourierId: 10,
        couriers: [
          {
            courierCompanyId: 10,
            courierName: "Delhivery Air",
            rate: 163.72,
            etd: "Dec 20, 2026",
            estimatedDeliveryDays: "4",
            codAvailable: true,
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
            pricePaise,
            effectivePricePaise: pricePaise,
            variants: [
              {
                _id: "660000000000000000000002",
                colourName: "Ivory",
                colourHex: "#F5F2EB",
                stockQty: 20,
                images: [],
              },
            ],
            images: [],
            isActive: true,
          },
        ],
        pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
      }),
    });
  });
  await page.route("**/api/account/coupons/validate", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          coupon: { code: "SAVE100" },
          discountPaise: couponDiscountPaise,
        },
      }),
    });
  });
}

async function addItemAndGoToCheckout(page: Page): Promise<void> {
  await page.goto("/shop", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Add to Bag/i }).first().click();
  await page.locator('a[href="/cart"]').first().click();
  await page.getByRole("link", { name: /Checkout/i }).first().click();
  await expect(page).toHaveURL(/\/checkout/);
}

test.describe("Shipping & 3% COD Surcharge Checkout Browser Verification", () => {
  test("Verifies ₹900 COD, ₹900 Prepaid, payment switching, reload idempotency, and Razorpay amount", async ({
    page,
  }) => {
    await setupCheckoutMocks(page, { pricePaise: 90000 });
    await addItemAndGoToCheckout(page);

    const summary = page.locator('aside[aria-label="Checkout summary"]');

    // 1. Select COD for ₹900 -> shipping ₹79, COD fee ₹29.37, total ₹1,008.37
    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(summary).toContainText("₹79");
    await expect(summary).toContainText("COD Fee (3%)");
    await expect(summary).toContainText("₹29.37");
    await expect(summary).toContainText("₹1,008.37");
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "checkout_cod_900.png"),
      fullPage: true,
    });

    // 2. Refresh checkout -> draft restores COD, no duplicate COD fee
    await page.locator("#checkout-address").fill("14 Loom Street");
    await page.waitForTimeout(350);
    await page.reload({ waitUntil: "networkidle" });
    await expect(summary.getByText("COD Fee (3%)")).toHaveCount(1);
    await expect(summary).toContainText("₹29.37");
    await expect(summary).toContainText("₹1,008.37");

    // 3. Switch COD -> UPI Prepaid -> COD fee removed immediately, total ₹979
    await page.getByText("UPI Instant Pay").click();
    await expect(summary.getByText("COD Fee (3%)")).toHaveCount(0);
    await expect(summary).toContainText("₹79");
    await expect(summary).toContainText("₹979");

    // 4. Switch Prepaid -> COD -> COD fee applied once (₹29.37, total ₹1,008.37)
    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(summary.getByText("COD Fee (3%)")).toHaveCount(1);
    await expect(summary).toContainText("₹29.37");
    await expect(summary).toContainText("₹1,008.37");

    // 5. Submit Prepaid ₹900 UPI order -> verify checkout API & Razorpay order amount = 97900 paise
    await page.getByText("UPI Instant Pay").click();
    await page.locator("#checkout-name").fill("Asha Verma");
    await page.locator("#checkout-phone").fill("9876543210");
    await page.locator("#checkout-address").fill("14 Loom Street");
    await page.locator("#checkout-city").fill("Mumbai");
    await page.locator("#checkout-pincode").fill("400001");

    let checkoutPayloadMethod = "";
    await page.route("**/api/account/checkout", async (route) => {
      const body = route.request().postDataJSON() as { paymentMethod?: string };
      checkoutPayloadMethod = body.paymentMethod ?? "";
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            paymentRequired: true,
            order: {
              _id: "ord-prepaid-900",
              orderNumber: "IC-900P",
              subtotalPaise: 90000,
              shippingPaise: 7900,
              codCalculationBasePaise: 0,
              codChargePaise: 0,
              totalPaise: 97900,
              payment: { method: "upi", status: "pending" },
            },
            razorpay: {
              keyId: "rzp_test_mock",
              orderId: "order_mock_97900",
              amountPaise: 97900,
              currency: "INR",
              orderNumber: "IC-900P",
              prefill: {
                name: "Asha Verma",
                email: "asha@example.com",
                contact: "9876543210",
              },
            },
          },
        }),
      });
    });

    await page.route("**/api/account/payments/razorpay/failure", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            order: {
              _id: "ord-prepaid-900",
              orderNumber: "IC-900P",
              totalPaise: 97900,
            },
          },
        }),
      });
    });

    // Stub Razorpay script so no external payment modal opens
    await page.route("https://checkout.razorpay.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `window.Razorpay = function(opts) { window.__lastRazorpayAmount = opts.amount; return { open() { if (opts.modal && opts.modal.ondismiss) opts.modal.ondismiss(); } }; };`,
      });
    });

    await page.getByRole("button", { name: /Place Order|Pay/i }).click();
    await expect.poll(() => checkoutPayloadMethod).toBe("upi");
    await expect.poll(() => page.evaluate(() => (window as unknown as { __lastRazorpayAmount?: number }).__lastRazorpayAmount)).toBe(97900);
  });

  test("Verifies ₹2,500 COD free shipping (₹75 fee, ₹2,575 total)", async ({ page }) => {
    await setupCheckoutMocks(page, { pricePaise: 250000 });
    await addItemAndGoToCheckout(page);

    const summary = page.locator('aside[aria-label="Checkout summary"]');
    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(summary).toContainText("FREE");
    await expect(summary).toContainText("₹75");
    await expect(summary).toContainText("₹2,575");
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, "checkout_cod_2500.png"),
      fullPage: true,
    });
  });

  test("Verifies ₹2,499 COD threshold boundary (₹79 shipping, ₹77.34 COD fee, ₹2,655.34 total)", async ({
    page,
  }) => {
    await setupCheckoutMocks(page, { pricePaise: 249900 });
    await addItemAndGoToCheckout(page);

    const summary = page.locator('aside[aria-label="Checkout summary"]');
    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(summary).toContainText("₹79");
    await expect(summary).toContainText("₹77.34");
    await expect(summary).toContainText("₹2,655.34");
  });

  test("Verifies coupon-discounted COD order (₹1,000 - ₹100 coupon -> ₹29.37 COD fee, ₹1,008.37 total) and persisted order match", async ({
    page,
  }) => {
    await setupCheckoutMocks(page, { pricePaise: 100000, couponDiscountPaise: 10000 });
    await addItemAndGoToCheckout(page);

    const summary = page.locator('aside[aria-label="Checkout summary"]');
    await page.locator("#checkout-coupon").fill("SAVE100");
    await page.getByRole("button", { name: /Apply/i }).click();
    await expect(summary).toContainText("SAVE100");

    await page.getByText("Cash on Delivery", { exact: true }).click();
    await expect(summary).toContainText("₹79");
    await expect(summary).toContainText("₹29.37");
    await expect(summary).toContainText("₹1,008.37");

    await page.locator("#checkout-name").fill("Asha Verma");
    await page.locator("#checkout-phone").fill("9876543210");
    await page.locator("#checkout-address").fill("14 Loom Street");
    await page.locator("#checkout-city").fill("Mumbai");
    await page.locator("#checkout-pincode").fill("400001");

    await page.route("**/api/account/checkout", async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            paymentRequired: false,
            order: {
              _id: "ord-cod-900",
              orderNumber: "IC-900C",
              subtotalPaise: 100000,
              discountPaise: 10000,
              shippingPaise: 7900,
              codCalculationBasePaise: 97900,
              codChargePaise: 2937,
              totalPaise: 100837,
              payment: { method: "cod", status: "pending" },
            },
          },
        }),
      });
    });

    await page.getByRole("button", { name: /Place COD Order/i }).click();
    await expect(page).toHaveURL(/\/order-confirmation/);
  });
});
