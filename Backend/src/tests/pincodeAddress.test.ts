import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

import { env } from "../config/env";
import { AddressModel } from "../models/address.model";
import { Order } from "../models/order.model";
import { accountService } from "../services/account.service";
import {
  lookupIndianPincode,
  resetPincodeCacheForTests,
} from "../services/pincode.service";

describe("Indian PIN Code Lookup Service", () => {
  before(() => {
    resetPincodeCacheForTests();
  });

  it("populates state, district, city, and suggestedLocality for single post office PIN", async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify([
          {
            Status: "Success",
            PostOffice: [
              {
                Name: "Palam Village",
                BranchType: "Sub Post Office",
                DeliveryStatus: "Delivery",
                Circle: "Delhi",
                District: "South West Delhi",
                Division: "New Delhi West",
                Region: "Delhi",
                Block: "Dwarka",
                State: "Delhi",
              },
            ],
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }) as typeof fetch;

    const result = await lookupIndianPincode("110045", mockFetch);
    assert.equal(result.pincode, "110045");
    assert.equal(result.state, "Delhi");
    assert.equal(result.district, "South West Delhi");
    assert.equal(result.city, "Dwarka");
    assert.equal(result.multiplePostOffices, false);
    assert.equal(result.suggestedLocality, "Palam Village");

    // Second call uses cache
    const cached = await lookupIndianPincode("110045", mockFetch);
    assert.equal(cached.pincode, "110045");
    assert.equal(calls, 1);
  });

  it("does not arbitrarily select a locality when multiple post offices exist", async () => {
    resetPincodeCacheForTests();
    const mockFetch = (async () =>
      new Response(
        JSON.stringify([
          {
            Status: "Success",
            PostOffice: [
              { Name: "Fort", BranchType: "Sub Post Office", District: "Mumbai", Block: "Mumbai", State: "Maharashtra" },
              { Name: "Nariman Point", BranchType: "Sub Post Office", District: "Mumbai", Block: "Mumbai", State: "Maharashtra" },
            ],
          },
        ]),
        { status: 200 }
      )) as typeof fetch;

    const result = await lookupIndianPincode("400001", mockFetch);
    assert.equal(result.multiplePostOffices, true);
    assert.equal(result.suggestedLocality, null);
    assert.equal(result.postOffices.length, 2);
  });

  it("rejects invalid PIN format with 400 INVALID_PINCODE", async () => {
    await assert.rejects(
      () => lookupIndianPincode("012345"),
      (err: unknown) => (err as { code?: string }).code === "INVALID_PINCODE"
    );
  });

  it("returns 404 PINCODE_NOT_FOUND when India Post reports no records", async () => {
    resetPincodeCacheForTests();
    const mockFetch = (async () =>
      new Response(JSON.stringify([{ Status: "Error", PostOffice: null }]), {
        status: 200,
      })) as typeof fetch;

    await assert.rejects(
      () => lookupIndianPincode("999999", mockFetch),
      (err: unknown) => (err as { code?: string }).code === "PINCODE_NOT_FOUND"
    );
  });

  it("returns 503 PINCODE_LOOKUP_UNAVAILABLE when both India Post and Shiprocket are unavailable", async () => {
    resetPincodeCacheForTests();
    const failingFetch = (async () => {
      throw new Error("Network timeout");
    }) as typeof fetch;

    await assert.rejects(
      () =>
        lookupIndianPincode("110001", {
          fetchImpl: failingFetch,
          isShiprocketConfigured: true,
          shiprocketClient: {
            authenticate: async () => {
              throw new Error("Shiprocket down");
            },
            getPostcodeDetails: async () => null,
          },
        }),
      (err: unknown) =>
        (err as { code?: string }).code === "PINCODE_LOOKUP_UNAVAILABLE"
    );
  });

  it("falls back to Shiprocket on India Post TLS failure (CERT_HAS_EXPIRED) without inventing district, and caches result", async () => {
    resetPincodeCacheForTests();
    const tlsFailFetch = (async () => {
      const err = new Error("fetch failed") as Error & { cause?: { code?: string } };
      err.cause = { code: "CERT_HAS_EXPIRED" };
      throw err;
    }) as typeof fetch;

    let srCalls = 0;
    const mockSrClient = {
      authenticate: async () => "sr-token",
      getPostcodeDetails: async () => {
        srCalls += 1;
        return {
          postcode: "110045",
          city: "South West Delhi",
          state: "Delhi",
          stateCode: "DL",
          country: "India",
          localities: ["Nasirpur", "Indira Park", "Dabri", "Palam Village"],
        };
      },
    };

    const result = await lookupIndianPincode("110045", {
      fetchImpl: tlsFailFetch,
      isShiprocketConfigured: true,
      shiprocketClient: mockSrClient,
    });
    assert.equal(result.provider, "Shiprocket");
    assert.equal(result.city, "South West Delhi");
    assert.equal(result.state, "Delhi");
    assert.equal(result.district, null);
    assert.equal(result.multiplePostOffices, true);
    assert.equal(result.suggestedLocality, null);
    assert.equal(result.postOffices.length, 4);

    // Second call uses cache
    const cached = await lookupIndianPincode("110045", {
      fetchImpl: tlsFailFetch,
      isShiprocketConfigured: true,
      shiprocketClient: mockSrClient,
    });
    assert.equal(cached.provider, "Shiprocket");
    assert.equal(srCalls, 1);
  });

  it("returns 404 PINCODE_NOT_FOUND when India Post times out and Shiprocket has no postcode details", async () => {
    resetPincodeCacheForTests();
    const timeoutFetch = (async () => {
      throw new DOMException("The operation was aborted", "AbortError");
    }) as typeof fetch;

    await assert.rejects(
      () =>
        lookupIndianPincode("888888", {
          fetchImpl: timeoutFetch,
          isShiprocketConfigured: true,
          shiprocketClient: {
            authenticate: async () => "sr-token",
            getPostcodeDetails: async () => null,
          },
        }),
      (err: unknown) => (err as { code?: string }).code === "PINCODE_NOT_FOUND"
    );
  });
});

describe("Saved Address Ownership & Order Snapshot Immutability", () => {
  const createdAddressIds: mongoose.Types.ObjectId[] = [];
  const createdOrderIds: mongoose.Types.ObjectId[] = [];
  const userA = new mongoose.Types.ObjectId().toString();
  const userB = new mongoose.Types.ObjectId().toString();

  before(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(env.MONGO_URI);
    }
  });

  after(async () => {
    if (createdAddressIds.length > 0) {
      await AddressModel.deleteMany({ _id: { $in: createdAddressIds } });
    }
    if (createdOrderIds.length > 0) {
      await Order.deleteMany({ _id: { $in: createdOrderIds } });
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

  it("prevents another customer from modifying or deleting a saved address and keeps order snapshots immutable", async () => {
    const addr = await accountService.createAddress(userA, {
      fullName: "Asha Verma",
      phone: "9876543210",
      houseNumber: "14",
      street: "Loom Street",
      locality: "Fort",
      postOffice: "Fort",
      line1: "14, Loom Street",
      line2: "Fort",
      landmark: "Near Clock Tower",
      city: "Mumbai",
      district: "Mumbai",
      state: "Maharashtra",
      pincode: "400001",
      country: "India",
      label: "Home",
      isDefault: true,
    });
    createdAddressIds.push(addr._id);

    await assert.rejects(
      () => accountService.updateAddress(userB, addr._id.toString(), { city: "Pune" }),
      (err: unknown) => (err as { statusCode?: number }).statusCode === 404
    );

    const orderDoc = await Order.create({
      orderNumber: `IC-SNAP-${Date.now()}`,
      userId: new mongoose.Types.ObjectId(userA),
      items: [
        {
          productId: new mongoose.Types.ObjectId(),
          variantId: new mongoose.Types.ObjectId(),
          name: "Chanderi Silk",
          colour: "Ivory",
          unit: "piece",
          quantity: 1,
          unitPricePaise: 200000,
          linePaise: 200000,
        },
      ],
      subtotalPaise: 200000,
      discountPaise: 0,
      shippingPaise: 7900,
      codChargePaise: 0,
      taxPaise: 0,
      totalPaise: 207900,
      status: "paid",
      payment: { method: "upi", status: "paid", refundedPaise: 0 },
      shippingAddress: {
        fullName: addr.fullName,
        phone: addr.phone,
        line1: addr.line1,
        line2: addr.line2,
        locality: addr.locality,
        postOffice: addr.postOffice,
        district: addr.district,
        city: addr.city,
        state: addr.state,
        pincode: addr.pincode,
        country: "India",
      },
    });
    createdOrderIds.push(orderDoc._id);

    await accountService.updateAddress(userA, addr._id.toString(), {
      city: "Jaipur",
      state: "Rajasthan",
      pincode: "302001",
    });

    const reloadedOrder = await Order.findById(orderDoc._id).lean();
    assert.equal(reloadedOrder?.shippingAddress.city, "Mumbai");
    assert.equal(reloadedOrder?.shippingAddress.pincode, "400001");
  });
});
