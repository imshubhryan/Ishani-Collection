import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceWishlistSession,
  createWishlistSessionState,
  executeWishlistRemove,
  hydrateAuthenticatedWishlist,
  isSameWishlistSession,
} from "./wishlistSession.ts";

const deferred = <T,>() => {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

test("Bug 1: Customer A failed request after logout never restores Customer A items", async () => {
  const state = createWishlistSessionState();
  advanceWishlistSession(state, "cust-A");
  let wishlistIds = ["prod-1"];
  const errors: unknown[] = [];

  const req = deferred<void>();
  const removePromise = executeWishlistRemove({
    state,
    productId: "prod-1",
    wasSaved: true,
    apiRemove: () => req.promise,
    optimisticRemove: () => {
      wishlistIds = wishlistIds.filter((id) => id !== "prod-1");
    },
    rollback: () => {
      wishlistIds = [...wishlistIds, "prod-1"];
    },
    onError: (err) => errors.push(err),
  });

  // Customer A logs out before request settles
  advanceWishlistSession(state, null);
  wishlistIds = [];

  req.reject(new Error("401 Unauthorized"));
  const result = await removePromise;

  assert.equal(result, false);
  assert.deepEqual(wishlistIds, []);
  assert.equal(errors.length, 0);
});

test("Bug 1: Customer A failed request after Customer B logs in never restores Customer A items", async () => {
  const state = createWishlistSessionState();
  advanceWishlistSession(state, "cust-A");
  let wishlistIds = ["prod-A"];
  const errors: unknown[] = [];

  const req = deferred<void>();
  const removePromise = executeWishlistRemove({
    state,
    productId: "prod-A",
    wasSaved: true,
    apiRemove: () => req.promise,
    optimisticRemove: () => {
      wishlistIds = wishlistIds.filter((id) => id !== "prod-A");
    },
    rollback: () => {
      wishlistIds = [...wishlistIds, "prod-A"];
    },
    onError: (err) => errors.push(err),
  });

  // Customer B logs in before Customer A's request settles
  advanceWishlistSession(state, "cust-B");
  wishlistIds = ["prod-B"];

  req.reject(new Error("Network error"));
  await removePromise;

  assert.deepEqual(wishlistIds, ["prod-B"]);
  assert.equal(errors.length, 0);
});

test("Bug 1: Guest operation before login does not overwrite authenticated state", async () => {
  const state = createWishlistSessionState();
  let wishlistIds = ["guest-1"];
  const capturedGen = state.sessionGen;
  const capturedUser = state.activeUserId;

  // User logs in
  advanceWishlistSession(state, "cust-A");
  wishlistIds = ["server-1"];

  assert.equal(isSameWishlistSession(state, capturedGen, capturedUser), false);
  assert.deepEqual(wishlistIds, ["server-1"]);
});

test("Bug 1: Old hydration resolving after newer user hydration is discarded", async () => {
  const state = createWishlistSessionState();
  let wishlistIds: string[] = [];

  const slowListA = deferred<string[]>();
  advanceWishlistSession(state, "cust-A");
  const hydrateA = hydrateAuthenticatedWishlist(
    state,
    "cust-A",
    {
      listWishlist: () => slowListA.promise,
      addWishlist: async () => undefined,
      removeWishlist: async () => undefined,
    },
    { getGuestIds: () => [], clearGuestIds: () => undefined },
    (ids) => {
      wishlistIds = ids;
    }
  );

  // Switch to Customer B and resolve B first
  advanceWishlistSession(state, "cust-B");
  const hydrateB = hydrateAuthenticatedWishlist(
    state,
    "cust-B",
    {
      listWishlist: async () => ["prod-B1"],
      addWishlist: async () => undefined,
      removeWishlist: async () => undefined,
    },
    { getGuestIds: () => [], clearGuestIds: () => undefined },
    (ids) => {
      wishlistIds = ids;
    }
  );
  assert.equal(await hydrateB, true);
  assert.deepEqual(wishlistIds, ["prod-B1"]);

  // Now Customer A's stale hydration resolves
  slowListA.resolve(["prod-A1", "prod-A2"]);
  assert.equal(await hydrateA, false);
  assert.deepEqual(wishlistIds, ["prod-B1"]);
});

test("Bug 1 & Bug 2: Current-session removal succeeds, failed removal rolls back, duplicate click is blocked", async () => {
  const state = createWishlistSessionState();
  advanceWishlistSession(state, "cust-A");
  let wishlistIds = ["prod-1", "prod-2"];
  const errors: unknown[] = [];

  // 1. Successful removal + duplicate click guard
  const slowOk = deferred<void>();
  const firstCall = executeWishlistRemove({
    state,
    productId: "prod-1",
    wasSaved: true,
    apiRemove: () => slowOk.promise,
    optimisticRemove: () => {
      wishlistIds = wishlistIds.filter((id) => id !== "prod-1");
    },
    rollback: () => {
      wishlistIds = [...wishlistIds, "prod-1"];
    },
    onError: (err) => errors.push(err),
  });

  // Duplicate click while prod-1 is pending
  const duplicateCall = await executeWishlistRemove({
    state,
    productId: "prod-1",
    wasSaved: true,
    apiRemove: async () => {
      throw new Error("Should not fire duplicate");
    },
    optimisticRemove: () => undefined,
    rollback: () => undefined,
    onError: (err) => errors.push(err),
  });
  assert.equal(duplicateCall, false);

  slowOk.resolve();
  assert.equal(await firstCall, true);
  assert.deepEqual(wishlistIds, ["prod-2"]);
  assert.equal(errors.length, 0);

  // 2. Failed removal rolls back and returns false (WishlistSection does not show false success)
  const failedCall = await executeWishlistRemove({
    state,
    productId: "prod-2",
    wasSaved: true,
    apiRemove: async () => {
      throw new Error("Server error 500");
    },
    optimisticRemove: () => {
      wishlistIds = wishlistIds.filter((id) => id !== "prod-2");
    },
    rollback: () => {
      wishlistIds = [...wishlistIds, "prod-2"];
    },
    onError: (err) => errors.push(err),
  });

  assert.equal(failedCall, false);
  assert.deepEqual(wishlistIds, ["prod-2"]);
  assert.equal(errors.length, 1);
});
