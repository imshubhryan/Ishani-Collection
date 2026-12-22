import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { env } from "../config/env";
import { Category } from "../models/category.model";
import { Product } from "../models/product.model";
import { UserModel } from "../models/user.model";

const ADMIN_EMAIL = "live-sync-admin@ishanicollection.local";
const CUSTOMER_EMAIL = "live-sync-customer@ishanicollection.local";
const PRODUCT_SLUG = "live-sync-test-silk-chanderi";
const TEST_PASSWORD = "LiveSyncTest!2026";

async function run(): Promise<void> {
  const mode = process.argv[2] ?? "seed";
  if (mode === "serve") {
    if (process.env.TEST_CLIENT_URL) {
      env.CLIENT_URL = process.env.TEST_CLIENT_URL;
    }
    if (process.env.TEST_PORT) {
      env.PORT = Number(process.env.TEST_PORT);
    }
    await import("../../server");
    return;
  }
  await mongoose.connect(env.MONGO_URI);

  try {
    if (mode === "cleanup") {
      await Product.deleteMany({ slug: PRODUCT_SLUG });
      await UserModel.deleteMany({ email: { $in: [ADMIN_EMAIL, CUSTOMER_EMAIL] } });
      console.log("CLEANUP_OK");
      return;
    }

    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);

    await UserModel.findOneAndUpdate(
      { email: ADMIN_EMAIL },
      {
        $set: {
          name: "Live Sync Admin",
          email: ADMIN_EMAIL,
          passwordHash,
          role: "admin",
          emailVerified: true,
          isActive: true,
          termsAccepted: true,
          privacyPolicyAccepted: true,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    await UserModel.findOneAndUpdate(
      { email: CUSTOMER_EMAIL },
      {
        $set: {
          name: "Live Sync Customer",
          email: CUSTOMER_EMAIL,
          passwordHash,
          role: "user",
          emailVerified: true,
          isActive: true,
          termsAccepted: true,
          privacyPolicyAccepted: true,
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    let category = await Category.findOne({ isActive: true }).lean();
    if (!category) {
      category = await Category.create({
        name: "Chanderi",
        slug: "chanderi",
        isActive: true,
        sortOrder: 1,
      });
    }

    const existing = await Product.findOne({ slug: PRODUCT_SLUG });
    if (existing) {
      existing.name = "Live Sync Test Silk";
      existing.pricePaise = 150000;
      existing.isActive = true;
      existing.isArchived = false;
      existing.variants[0].stockQty = 10;
      await existing.save();
    } else {
      await Product.create({
        name: "Live Sync Test Silk",
        slug: PRODUCT_SLUG,
        sku: "LIVE-SYNC-001",
        description: "Temporary seeded product for live sync verification.",
        workType: "Woven",
        composition: "Pure Silk",
        width: "44 inches",
        category: category._id,
        collections: [],
        saleUnit: "piece",
        minOrderQty: 1,
        orderStep: 1,
        pricePaise: 150000,
        isActive: true,
        isArchived: false,
        variants: [
          {
            colourName: "Ivory",
            colourHex: "#F5F0E8",
            sku: "LIVE-SYNC-001-IVR",
            stockQty: 10,
            images: [],
          },
        ],
      });
    }

    console.log(
      JSON.stringify({
        adminEmail: ADMIN_EMAIL,
        customerEmail: CUSTOMER_EMAIL,
        password: TEST_PASSWORD,
        slug: PRODUCT_SLUG,
      })
    );
  } finally {
    await mongoose.disconnect();
  }
}

void run();
