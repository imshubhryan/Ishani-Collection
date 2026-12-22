import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "mobile-375x812", width: 375, height: 812, isMobile: true },
  { name: "mobile-390x844", width: 390, height: 844, isMobile: true },
  { name: "tablet-768x1024", width: 768, height: 1024, isMobile: true },
  { name: "desktop-1440x900", width: 1440, height: 900, isMobile: false },
  { name: "wide-1920x1080", width: 1920, height: 1080, isMobile: false },
] as const;

const ROUTES = [
  { name: "home", path: "/" },
  { name: "shop", path: "/shop" },
  { name: "pdp", path: "/products/chanderi-tissue-gold-border-dupatta" },
  { name: "cart", path: "/cart" },
  { name: "checkout", path: "/checkout" },
] as const;

const SCREENSHOT_ROOT = path.resolve(process.cwd(), "..", "qa-artifacts", "screenshots");

test.describe("Responsive Visual & Layout Audit Across 5 Viewports", () => {
  for (const vp of VIEWPORTS) {
    test.describe(`${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      for (const route of ROUTES) {
        test(`Captures and checks layout on ${route.name} (${vp.width}x${vp.height})`, async ({
          page,
        }) => {
          // Ensure cart has an item for /cart and /checkout visual checks
          if (route.name === "cart" || route.name === "checkout") {
            await page.addInitScript(() => {
              const existing = localStorage.getItem("ishani_cart_v1");
              if (!existing || existing === "[]") {
                localStorage.setItem(
                  "ishani_cart_v1",
                  JSON.stringify([
                    {
                      productId: "6b192e98e0d0cd6cb9b5c26a",
                      slug: "chanderi-tissue-gold-border-dupatta",
                      name: "Chanderi Tissue Gold Border Dupatta",
                      variantId: "6b192e98e0d0cd6cb9b5c269",
                      variantName: "Pale Champagne",
                      quantity: 1,
                      unitPriceInr: 6200,
                      saleUnit: "piece",
                      unitShort: "pc",
                      minQuantity: 1,
                      stepQuantity: 1,
                    },
                  ])
                );
              }
            });
          }

          await page.goto(route.path, { waitUntil: "networkidle" });
          await page.waitForTimeout(250);

          // Trigger any below-the-fold lazy images to load before checking naturalWidth
          await page.evaluate(async () => {
            window.scrollTo(0, document.body.scrollHeight);
            await new Promise((r) => setTimeout(r, 250));
            window.scrollTo(0, 0);
          });
          await page.waitForTimeout(200);

          // 1. Check horizontal overflow
          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(
            overflow.scrollWidth,
            `Horizontal overflow on ${route.path} at ${vp.name}`
          ).toBeLessThanOrEqual(overflow.innerWidth + 1);

          // 2. Check all visible images loaded cleanly
          const brokenImages = await page.evaluate(() => {
            const imgs = Array.from(document.querySelectorAll("img"));
            return imgs
              .filter((img) => {
                const style = getComputedStyle(img);
                return style.display !== "none" && style.visibility !== "hidden" && img.offsetParent !== null;
              })
              .filter((img) => !img.complete || img.naturalWidth === 0)
              .map((img) => img.getAttribute("src") ?? img.alt);
          });
          expect(brokenImages, `Broken images on ${route.path}`).toEqual([]);

          // 3. Check mobile bottom nav visibility vs desktop
          const bottomNav = page.locator("nav.ic-bottom-nav");
          if (vp.width <= 768) {
            await expect(bottomNav).toBeVisible();
          } else {
            await expect(bottomNav).toBeHidden();
          }

          // 4. Save screenshot
          const dir = path.join(SCREENSHOT_ROOT, vp.name);
          fs.mkdirSync(dir, { recursive: true });
          await page.screenshot({
            path: path.join(dir, `${route.name}.png`),
            fullPage: false,
          });
        });
      }

      if (vp.width <= 768) {
        test(`Shop filter drawer opens and closes cleanly at ${vp.name}`, async ({ page }) => {
          await page.goto("/shop", { waitUntil: "networkidle" });
          const filterBtn = page.getByRole("button", { name: /filter/i }).first();
          await expect(filterBtn).toBeVisible();
          await filterBtn.click();

          const closeBtn = page.getByRole("button", { name: /close|apply|done/i }).first();
          await expect(closeBtn).toBeVisible();
          await closeBtn.click();
        });
      }
    });
  }
});
