import assert from "node:assert/strict";
import test from "node:test";
import { createThrottle } from "./useThrottle.ts";

test("createThrottle invokes immediately, throttles rapid calls, and cleans up on cancel", async () => {
  let count = 0;
  const throttled = createThrottle(() => {
    count += 1;
  }, 50);

  throttled();
  throttled();
  throttled();
  assert.equal(count, 1);

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(count, 2);

  await new Promise((r) => setTimeout(r, 60));
  throttled();
  throttled();
  throttled.cancel();
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(count, 3);
});
