import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".webp")) {
      return {
        format: "module",
        shortCircuit: true,
        source: 'export default "/mock-chanderi.webp";',
      };
    }
    return nextLoad(url, context);
  },
});

const {
  getPublicBanners,
  getPublicSettings,
  invalidatePublicStoreCache,
  setSettingsCacheTtlForTests,
} = await import("./publicStore.service.ts");
const {
  getPublicProducts,
  invalidatePublicProductsCache,
  setProductsCacheTtlForTests,
} = await import("./publicProducts.service.ts");
const {
  emitStorefrontSyncInvalidation,
  resetStorefrontSyncForTests,
  subscribeStorefrontSync,
} = await import("./storefrontSync.ts");

test("Bug 2 & Fallback Safety: getPublicSettings caches, invalidates cleanly, and rejects on API error", async () => {
  const origFetch = globalThis.fetch;
  let callCount = 0;
  let currentThreshold = 149900;
  let shouldFail = false;

  globalThis.fetch = (async () => {
    callCount += 1;
    if (shouldFail) {
      return new Response(JSON.stringify({ message: "Service down" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({
        settings: {
          storeName: "Ishani Collection",
          freeShippingAbovePaise: currentThreshold,
          shippingFlatRatePaise: 18000,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    invalidatePublicStoreCache();

    // Concurrent calls deduplicate to 1 fetch
    const [s1, s2] = await Promise.all([getPublicSettings(), getPublicSettings()]);
    assert.equal(callCount, 1);
    assert.equal(s1.freeShippingAbovePaise, 149900);
    assert.equal(s2.freeShippingAbovePaise, 149900);

    // Cached hit does not refetch
    const s3 = await getPublicSettings();
    assert.equal(callCount, 1);
    assert.equal(s3.freeShippingAbovePaise, 149900);

    // Admin mutation invalidates cache -> next call fetches updated threshold
    currentThreshold = 0;
    invalidatePublicStoreCache();
    const s4 = await getPublicSettings();
    assert.equal(callCount, 2);
    assert.equal(s4.freeShippingAbovePaise, 0);

    // API failure rejects instead of silently returning fake defaults
    invalidatePublicStoreCache();
    shouldFail = true;
    await assert.rejects(() => getPublicSettings());
  } finally {
    invalidatePublicStoreCache();
    globalThis.fetch = origFetch;
  }
});

test("Selective storefront sync invalidates only affected caches and coalesces event storms", async () => {
  const origFetch = globalThis.fetch;
  let settingsCalls = 0;
  let bannerCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/public/banners")) {
      bannerCalls += 1;
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    settingsCalls += 1;
    return new Response(
      JSON.stringify({
        settings: {
          storeName: "Ishani Collection",
          freeShippingAbovePaise: 250000,
          shippingFlatRatePaise: 7900,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    invalidatePublicStoreCache();
    resetStorefrontSyncForTests();

    await getPublicSettings();
    await getPublicBanners();
    assert.equal(settingsCalls, 1);
    assert.equal(bannerCalls, 1);

    // Invalidating "banners" must NOT clear cachedSettings
    emitStorefrontSyncInvalidation("banners", { immediate: true });
    await getPublicSettings();
    await getPublicBanners();
    assert.equal(settingsCalls, 1);
    assert.equal(bannerCalls, 2);

    // Rapid burst of 5 product events coalesces into 1 subscriber notification
    let productNotifications = 0;
    const unsub = subscribeStorefrontSync(["products"], () => {
      productNotifications += 1;
    });
    for (let i = 0; i < 5; i += 1) {
      emitStorefrontSyncInvalidation("products");
    }
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(productNotifications, 1);
    unsub();
  } finally {
    resetStorefrontSyncForTests();
    invalidatePublicStoreCache();
    globalThis.fetch = origFetch;
  }
});

test("TTL expiration refetches cachedSettings and cachedProducts for guest sessions", async () => {
  const origFetch = globalThis.fetch;
  let settingsCalls = 0;
  let productsCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/public/products")) {
      productsCalls += 1;
      return new Response(
        JSON.stringify({
          items: [
            {
              _id: "p1",
              slug: "silk-v1",
              name: productsCalls === 1 ? "Silk V1" : "Silk V2",
              pricePaise: productsCalls === 1 ? 100000 : 120000,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    settingsCalls += 1;
    return new Response(
      JSON.stringify({
        settings: {
          storeName: "Ishani Collection",
          freeShippingAbovePaise: settingsCalls === 1 ? 250000 : 150000,
          shippingFlatRatePaise: 7900,
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    invalidatePublicStoreCache();
    invalidatePublicProductsCache();
    setSettingsCacheTtlForTests(40);
    setProductsCacheTtlForTests(40);

    const s1 = await getPublicSettings();
    const p1 = await getPublicProducts();
    assert.equal(s1.freeShippingAbovePaise, 250000);
    assert.equal(p1[0].name, "Silk V1");

    // Within TTL -> returns cached
    await getPublicSettings();
    await getPublicProducts();
    assert.equal(settingsCalls, 1);
    assert.equal(productsCalls, 1);

    // After TTL -> refetches fresh data
    await new Promise((r) => setTimeout(r, 60));
    const s2 = await getPublicSettings();
    const p2 = await getPublicProducts();
    assert.equal(settingsCalls, 2);
    assert.equal(productsCalls, 2);
    assert.equal(s2.freeShippingAbovePaise, 150000);
    assert.equal(p2[0].name, "Silk V2");
  } finally {
    setSettingsCacheTtlForTests();
    setProductsCacheTtlForTests();
    invalidatePublicStoreCache();
    invalidatePublicProductsCache();
    globalThis.fetch = origFetch;
  }
});
