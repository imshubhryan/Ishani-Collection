import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, it } from "node:test";

process.env.JWT_SECRET ??= "test-jwt-secret-for-public-contract-tests-1234";
process.env.CLIENT_URL ??= "http://localhost:5173";

import app from "../app";
import { bannerDao } from "../dao/banner.dao";
import { categoryDao } from "../dao/category.dao";
import { collectionDao } from "../dao/collection.dao";

const startTestServer = (): Promise<{ server: http.Server; baseUrl: string }> =>
  new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });

const closeServer = (server: http.Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });

describe("Bug 3: Public Categories & Collections API Contract", () => {
  const origFindBanners = bannerDao.findActivePublic;
  const origFindCats = categoryDao.findActivePublic;
  const origFindCols = collectionDao.findActivePublic;

  afterEach(() => {
    bannerDao.findActivePublic = origFindBanners;
    categoryDao.findActivePublic = origFindCats;
    collectionDao.findActivePublic = origFindCols;
  });

  it("returns stable slug and expected fields without _id or unsupported collection sortOrder", async () => {
    categoryDao.findActivePublic = async () =>
      [
        {
          name: "Silk",
          slug: "silk",
          image: { url: "https://example.com/silk.jpg", publicId: "silk" },
          sortOrder: 1,
        },
        {
          name: "Cotton & Mulmul",
          slug: "cotton-mulmul",
          image: null,
          sortOrder: 2,
        },
      ] as unknown as ReturnType<typeof origFindCats>;

    collectionDao.findActivePublic = async () =>
      [
        {
          name: "Bridal & Festive",
          slug: "bridal-festive",
          description: "Heirloom weaves",
          banner: null,
        },
      ] as unknown as ReturnType<typeof origFindCols>;

    const { server, baseUrl } = await startTestServer();
    try {
      const catRes = await fetch(`${baseUrl}/api/public/categories`);
      assert.equal(catRes.status, 200);
      const catJson = (await catRes.json()) as {
        items: Array<Record<string, unknown>>;
      };
      assert.equal(catJson.items.length, 2);
      assert.equal("_id" in catJson.items[0]!, false);
      assert.equal(catJson.items[0]?.slug, "silk");
      assert.equal(typeof catJson.items[0]?.sortOrder, "number");

      const colRes = await fetch(`${baseUrl}/api/public/collections`);
      assert.equal(colRes.status, 200);
      const colJson = (await colRes.json()) as {
        items: Array<Record<string, unknown>>;
      };
      assert.equal(colJson.items.length, 1);
      assert.equal("_id" in colJson.items[0]!, false);
      assert.equal("sortOrder" in colJson.items[0]!, false);
      assert.equal(colJson.items[0]?.slug, "bridal-festive");
      assert.equal(colJson.items[0]?.description, "Heirloom weaves");

      bannerDao.findActivePublic = async () =>
        [
          {
            _id: "507f1f77bcf86cd799439011",
            title: "Festive Silks",
            subtitle: "Direct from weavers",
            link: "/shop",
            placement: "strip",
            sortOrder: 1,
            image: { url: "https://example.com/banner.jpg" },
          },
        ] as unknown as ReturnType<typeof origFindBanners>;

      const banRes = await fetch(`${baseUrl}/api/public/banners`);
      assert.equal(banRes.status, 200);
      const banJson = (await banRes.json()) as {
        items: Array<Record<string, unknown>>;
      };
      assert.equal(banJson.items.length, 1);
      assert.equal(banJson.items[0]?._id, "507f1f77bcf86cd799439011");
      assert.equal(banJson.items[0]?.placement, "strip");
    } finally {
      await closeServer(server);
    }
  });
});
