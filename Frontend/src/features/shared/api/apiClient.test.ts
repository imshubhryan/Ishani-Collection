import assert from "node:assert/strict";
import test from "node:test";
import { authService } from "../../auth/services/auth.service.ts";
import {
  ApiError,
  apiDownloadBlob,
  apiRequest,
  apiUpload,
  parseRetryAfterMs,
  resetAuthClientStateForTests,
  setUnauthorizedHandler,
} from "./apiClient.ts";

test("P1 Auth Client: deduplicates concurrent authService.getMe() calls into one fetch", async () => {
  resetAuthClientStateForTests();
  let calls = 0;
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(
      JSON.stringify({
        user: { _id: "u1", name: "Test", email: "t@example.com", role: "customer" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    const [r1, r2, r3] = await Promise.all([
      authService.getMe(),
      authService.getMe(),
      authService.getMe(),
    ]);
    assert.equal(calls, 1);
    assert.equal(r1.user._id, "u1");
    assert.equal(r2.user._id, "u1");
    assert.equal(r3.user._id, "u1");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("P1 Auth Client: 429 respects Retry-After cooldown and does not trigger onUnauthorized", async () => {
  resetAuthClientStateForTests();
  let unauthorizedCalls = 0;
  let fetchCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ message: "Too many requests" }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "10" },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => apiRequest("/api/auth/me"),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.retryAfterMs === 10_000
    );
    assert.equal(unauthorizedCalls, 0);
    assert.equal(fetchCalls, 1);

    // Subsequent call within cooldown fails fast without hitting network
    await assert.rejects(
      () => apiRequest("/api/auth/me"),
      (err: unknown) => err instanceof ApiError && err.status === 429
    );
    assert.equal(fetchCalls, 1);
    assert.equal(parseRetryAfterMs("5"), 5000);
  } finally {
    globalThis.fetch = origFetch;
    resetAuthClientStateForTests();
  }
});

test("P1 Auth Client: 401 refreshes once and fires onUnauthorized when refresh fails", async () => {
  resetAuthClientStateForTests();
  let unauthorizedCalls = 0;
  let refreshCalls = 0;
  setUnauthorizedHandler(() => {
    unauthorizedCalls += 1;
  });

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/auth/csrf-token")) {
      return new Response(JSON.stringify({ csrfToken: "c1" }), { status: 200 });
    }
    if (url.includes("/api/auth/refresh")) {
      refreshCalls += 1;
      return new Response(JSON.stringify({ message: "Expired" }), { status: 401 });
    }
    return new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => apiRequest("/api/account/profile"),
      (err: unknown) => err instanceof ApiError && err.status === 401
    );
    assert.equal(refreshCalls, 1);
    assert.equal(unauthorizedCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
    resetAuthClientStateForTests();
  }
});

test("P1 Network Error: apiRequest and apiUpload normalize fetch TypeError to ApiError NETWORK_ERROR and preserve AbortError", async () => {
  resetAuthClientStateForTests();
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => apiRequest("/api/public/settings"),
      (err: unknown) => err instanceof ApiError && err.status === 0 && err.code === "NETWORK_ERROR"
    );

    const formData = new FormData();
    await assert.rejects(
      () => apiUpload("/api/admin/upload", formData),
      (err: unknown) => err instanceof ApiError && err.status === 0 && err.code === "NETWORK_ERROR"
    );

    globalThis.fetch = (async () => {
      throw new DOMException("The operation was aborted.", "AbortError");
    }) as typeof fetch;

    await assert.rejects(
      () => apiRequest("/api/public/settings"),
      (err: unknown) => err instanceof ApiError && err.status === 408 && err.code === "REQUEST_TIMEOUT"
    );
  } finally {
    globalThis.fetch = origFetch;
    resetAuthClientStateForTests();
  }
});

test("P2 Upload & Blob: apiUpload retries 403 CSRF_TOKEN_INVALID and apiDownloadBlob refreshes 401", async () => {
  resetAuthClientStateForTests();
  const origFetch = globalThis.fetch;
  let uploadCalls = 0;
  let downloadCalls = 0;
  let refreshCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/api/auth/csrf-token")) {
      return new Response(JSON.stringify({ csrfToken: "fresh-csrf" }), { status: 200 });
    }
    if (url.includes("/api/auth/refresh")) {
      refreshCalls += 1;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes("/api/admin/uploads/images")) {
      uploadCalls += 1;
      if (uploadCalls === 1) {
        return new Response(JSON.stringify({ code: "CSRF_TOKEN_INVALID", message: "Bad CSRF" }), {
          status: 403,
        });
      }
      return new Response(JSON.stringify({ url: "https://cdn.example/img.webp" }), { status: 200 });
    }
    if (url.includes("/api/admin/orders/export")) {
      downloadCalls += 1;
      if (downloadCalls === 1) {
        return new Response(JSON.stringify({ message: "Expired" }), { status: 401 });
      }
      return new Response("id,total\n1,100\n", {
        status: 200,
        headers: { "Content-Type": "text/csv" },
      });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;

  try {
    const uploadRes = await apiUpload<{ url: string }>("/api/admin/uploads/images", new FormData());
    assert.equal(uploadRes.url, "https://cdn.example/img.webp");
    assert.equal(uploadCalls, 2);

    const blob = await apiDownloadBlob("/api/admin/orders/export");
    const csvText = await blob.text();
    assert.match(csvText, /id,total/);
    assert.equal(refreshCalls, 1);
    assert.equal(downloadCalls, 2);
  } finally {
    globalThis.fetch = origFetch;
    resetAuthClientStateForTests();
  }
});
