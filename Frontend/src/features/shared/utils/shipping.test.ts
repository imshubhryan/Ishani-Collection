import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateRemainingForFreeShippingInr,
  calculateShippingInr,
} from "./shipping.ts";

test("Bug 1: freeShippingAbovePaise === 0 yields 0 shipping even when flat rate > 0", () => {
  assert.equal(calculateShippingInr(500, 18000, 0), 0);
  assert.equal(calculateShippingInr(1, 25000, 0), 0);
});

test("Bug 1: positive threshold charges flat rate below threshold and 0 at/above threshold", () => {
  // Threshold: Rs 1499 (149900 paise), Flat rate: Rs 180 (18000 paise)
  assert.equal(calculateShippingInr(1498, 18000, 149900), 180);
  assert.equal(calculateShippingInr(1499, 18000, 149900), 0);
  assert.equal(calculateShippingInr(2500, 18000, 149900), 0);
});

test("Bug 1: discount dropping subtotal below threshold restores flat shipping charge", () => {
  const subtotal = 1600;
  const discount = 200; // discountedSubtotal = 1400 < 1499
  const discountedSubtotal = Math.max(0, subtotal - discount);

  assert.equal(calculateShippingInr(subtotal, 18000, 149900), 0);
  assert.equal(calculateShippingInr(discountedSubtotal, 18000, 149900), 180);
});

test("Bug 1: empty/zero subtotal always has 0 shipping", () => {
  assert.equal(calculateShippingInr(0, 18000, 149900), 0);
  assert.equal(calculateShippingInr(0, 18000, 0), 0);
});

test("Production ₹79 / ₹2,500 shipping rule and remaining amount", () => {
  assert.equal(calculateShippingInr(0, 7900, 250000), 0);
  assert.equal(calculateShippingInr(999, 7900, 250000), 79);
  assert.equal(calculateShippingInr(2000, 7900, 250000), 79);
  assert.equal(calculateShippingInr(2499, 7900, 250000), 79);
  assert.equal(calculateShippingInr(2500, 7900, 250000), 0);
  assert.equal(calculateShippingInr(3000, 7900, 250000), 0);

  assert.equal(calculateRemainingForFreeShippingInr(0, 250000), 2500);
  assert.equal(calculateRemainingForFreeShippingInr(2000, 250000), 500);
  assert.equal(calculateRemainingForFreeShippingInr(2499, 250000), 1);
  assert.equal(calculateRemainingForFreeShippingInr(2500, 250000), 0);
  assert.equal(calculateRemainingForFreeShippingInr(3000, 250000), 0);
});
