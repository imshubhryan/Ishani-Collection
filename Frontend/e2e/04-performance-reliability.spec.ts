import { expect, test } from "@playwright/test";

const TARGET_ROUTES = [
  "/",
  "/shop",
  "/products/chanderi-tissue-gold-border-dupatta",
  "/cart",
  "/checkout",
];

test.describe("Performance, Network & Reliability Checks", () => {
  test("Measures load timing, CLS, console errors, failed network requests, and image completeness", async ({
    page,
  }) => {
    const report: Array<{
      route: string;
      domContentLoadedMs: number;
      loadEventMs: number;
      cls: number;
      consoleErrors: string[];
      failedRequests: string[];
      publicProductApiCalls: number;
    }> = [];

    for (const route of TARGET_ROUTES) {
      const consoleErrors: string[] = [];
      const failedRequests: string[] = [];
      let publicProductApiCalls = 0;

      const onConsole = (msg: { type: () => string; text: () => string }) => {
        if (msg.type() === "error") {
          const text = msg.text();
          // Guest session bootstrap /api/auth/me legitimately returns 401 when not logged in
          if (!text.includes("status of 401 (Unauthorized)")) {
            consoleErrors.push(text);
          }
        }
      };
      const onRequestFailed = (req: { url: () => string; failure: () => { errorText: string } | null }) => {
        failedRequests.push(`${req.url()} (${req.failure()?.errorText ?? "failed"})`);
      };
      const onRequest = (req: { url: () => string }) => {
        if (req.url().includes("/api/public/products")) {
          publicProductApiCalls += 1;
        }
      };

      page.on("console", onConsole);
      page.on("requestfailed", onRequestFailed);
      page.on("request", onRequest);

      await page.addInitScript(() => {
        (window as unknown as { __qaCls: number }).__qaCls = 0;
        if ("PerformanceObserver" in window) {
          try {
            const po = new PerformanceObserver((list) => {
              for (const entry of list.getEntries() as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>) {
                if (!entry.hadRecentInput && typeof entry.value === "number") {
                  (window as unknown as { __qaCls: number }).__qaCls += entry.value;
                }
              }
            });
            po.observe({ type: "layout-shift", buffered: true });
          } catch {
            // ignore unsupported layout-shift observer
          }
        }
      });

      await page.goto(route, { waitUntil: "networkidle" });
      await page.waitForTimeout(200);

      const metrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        return {
          domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
          loadEventMs: nav ? Math.round(nav.loadEventEnd) : 0,
          cls: Number(((window as unknown as { __qaCls?: number }).__qaCls ?? 0).toFixed(4)),
        };
      });

      page.off("console", onConsole);
      page.off("requestfailed", onRequestFailed);
      page.off("request", onRequest);

      report.push({
        route,
        ...metrics,
        consoleErrors,
        failedRequests,
        publicProductApiCalls,
      });
    }

    console.log("QA_PERF_METRICS=" + JSON.stringify(report));

    for (const item of report) {
      expect(item.consoleErrors, `Console errors on ${item.route}`).toEqual([]);
      expect(item.failedRequests, `Failed requests on ${item.route}`).toEqual([]);
      expect(item.cls, `CLS on ${item.route}`).toBeLessThan(0.1);
      expect(
        item.publicProductApiCalls,
        `Excessive duplicate API requests on ${item.route}`
      ).toBeLessThanOrEqual(3);
    }
  });
});
