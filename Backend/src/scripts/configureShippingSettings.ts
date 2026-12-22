import fs from "node:fs";
import path from "node:path";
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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

import { env } from "../config/env";
import { Settings } from "../models/settings.model";

const TARGET_SHIPPING_SETTINGS = {
  shippingProvider: "Shiprocket Lite",
  baseCourierCostPaise: 5000, // ₹50 planning assumption
  shippingFlatRatePaise: 7900, // ₹79 customer shipping charge
  freeShippingAbovePaise: 250000, // ₹2,500 free shipping threshold
  platformFeePaise: 0, // ₹0 fixed platform fee
  codChargesStatus: "pending_verification" as const,
};

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const dbArg = args.find((a) => a.startsWith("--db="));
  const dbName = dbArg ? dbArg.slice("--db=".length).trim() : undefined;

  await mongoose.connect(env.MONGO_URI, dbName ? { dbName } : undefined);
  try {
    const existing = await Settings.findOne().lean().exec();
    console.log("Database:", mongoose.connection.name);
    console.log("Mode:", apply ? "APPLY" : "DRY-RUN");
    console.log("Current shipping settings:", {
      shippingProvider: existing?.shippingProvider ?? null,
      baseCourierCostPaise: existing?.baseCourierCostPaise ?? null,
      shippingFlatRatePaise: existing?.shippingFlatRatePaise ?? null,
      freeShippingAbovePaise: existing?.freeShippingAbovePaise ?? null,
      platformFeePaise: existing?.platformFeePaise ?? null,
      codChargesStatus: existing?.codChargesStatus ?? null,
    });

    if (!apply) {
      console.log("Target shipping settings (pass --apply to persist):", TARGET_SHIPPING_SETTINGS);
      return;
    }

    const updated = await Settings.findOneAndUpdate(
      {},
      { $set: TARGET_SHIPPING_SETTINGS },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    )
      .lean()
      .exec();

    console.log("Updated shipping settings:", {
      shippingProvider: updated?.shippingProvider,
      baseCourierCostPaise: updated?.baseCourierCostPaise,
      shippingFlatRatePaise: updated?.shippingFlatRatePaise,
      freeShippingAbovePaise: updated?.freeShippingAbovePaise,
      platformFeePaise: updated?.platformFeePaise,
      codChargesStatus: updated?.codChargesStatus,
    });
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("Failed to configure shipping settings:", err);
  process.exit(1);
});
