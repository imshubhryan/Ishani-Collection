import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCouponRules } from "../services/coupon.service";

const baseCoupon = {
  code: "SILK10",
  type: "percent" as const,
  value: 10,
  maxDiscountPaise: 50_000,
  minOrderPaise: 100_000,
  startsAt: new Date("2026-01-01T00:00:00Z"),
  endsAt: new Date("2026-12-31T23:59:59Z"),
  usageLimit: 100,
  perUserLimit: 2,
  usedCount: 10,
  isActive: true,
};

describe("evaluateCouponRules", () => {
  it("applies percentage discount within maxDiscountPaise cap", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 200_000,
      userUsageCount: 0,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(res.valid, true);
    assert.equal(res.discountPaise, 20_000);
  });

  it("caps percentage discount at maxDiscountPaise", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 1_000_000,
      userUsageCount: 0,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(res.valid, true);
    assert.equal(res.discountPaise, 50_000);
  });

  it("applies flat discount and clamps to subtotal", () => {
    const flatCoupon = {
      ...baseCoupon,
      code: "FLAT300",
      type: "flat" as const,
      value: 30_000,
      maxDiscountPaise: undefined,
      minOrderPaise: 0,
    };
    const resNormal = evaluateCouponRules(flatCoupon, {
      subtotalPaise: 80_000,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(resNormal.valid, true);
    assert.equal(resNormal.discountPaise, 30_000);

    const resClamped = evaluateCouponRules(flatCoupon, {
      subtotalPaise: 20_000,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(resClamped.valid, true);
    assert.equal(resClamped.discountPaise, 20_000);
  });

  it("rejects inactive coupon", () => {
    const res = evaluateCouponRules(
      { ...baseCoupon, isActive: false },
      { subtotalPaise: 200_000, now: new Date("2026-06-01T00:00:00Z") }
    );
    assert.equal(res.valid, false);
    assert.equal(res.discountPaise, 0);
    assert.match(res.reason ?? "", /inactive/i);
  });

  it("rejects coupon before startsAt", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 200_000,
      now: new Date("2025-12-31T00:00:00Z"),
    });
    assert.equal(res.valid, false);
    assert.match(res.reason ?? "", /not active yet/i);
  });

  it("rejects expired coupon after endsAt", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 200_000,
      now: new Date("2027-01-01T00:00:00Z"),
    });
    assert.equal(res.valid, false);
    assert.match(res.reason ?? "", /expired/i);
  });

  it("rejects when global usageLimit is reached", () => {
    const res = evaluateCouponRules(
      { ...baseCoupon, usedCount: 100, usageLimit: 100 },
      { subtotalPaise: 200_000, now: new Date("2026-06-01T00:00:00Z") }
    );
    assert.equal(res.valid, false);
    assert.match(res.reason ?? "", /usage limit/i);
  });

  it("rejects when perUserLimit is reached", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 200_000,
      userUsageCount: 2,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(res.valid, false);
    assert.match(res.reason ?? "", /per-user/i);
  });

  it("rejects when subtotal is below minOrderPaise", () => {
    const res = evaluateCouponRules(baseCoupon, {
      subtotalPaise: 90_000,
      now: new Date("2026-06-01T00:00:00Z"),
    });
    assert.equal(res.valid, false);
    assert.match(res.reason ?? "", /minimum order/i);
  });
});
