import mongoose from "mongoose";
import { connectDB } from "../config/db";
import { env } from "../config/env";
import { Category } from "../models/category.model";
import { CollectionModel } from "../models/collection.model";
import { Product, type SaleUnit, type WorkType } from "../models/product.model";

const SAMPLE_CATEGORIES = [
  { name: "Silk", slug: "silk", sortOrder: 1 },
  { name: "Cotton & Mulmul", slug: "cotton-mulmul", sortOrder: 2 },
  { name: "Georgette", slug: "georgette", sortOrder: 3 },
  { name: "Linen & Cotton-Silk", slug: "linen-cotton-silk", sortOrder: 4 },
  { name: "Organza & Tissue", slug: "organza-tissue", sortOrder: 5 },
] as const;

const SAMPLE_COLLECTIONS = [
  {
    name: "Festive Edit",
    slug: "festive-edit",
    description: "Handwoven zari silks and luminous brocades curated for celebrations.",
  },
  {
    name: "Wedding Edit",
    slug: "wedding-edit",
    description: "Heirloom Banarasi katan and bridal tissue weaves from master clusters.",
  },
  {
    name: "Everyday Handloom",
    slug: "everyday-handloom",
    description: "Breathable unbleached mulmul, linen, and cotton-silk yardage.",
  },
] as const;

interface SampleProductSeed {
  name: string;
  slug: string;
  description: string;
  categorySlug: string;
  collectionSlugs: string[];
  workType: WorkType;
  composition: string;
  width: string;
  care: string;
  origin: string;
  saleUnit: SaleUnit;
  minOrderQty: number;
  orderStep: number;
  pricePaise: number;
  mrpPaise?: number;
  gstPercent: number;
  sku: string;
  tags: string[];
  isFeatured: boolean;
  variants: Array<{
    colourName: string;
    colourHex: string;
    sku: string;
    stockQty: number;
  }>;
}

const SAMPLE_PRODUCTS: SampleProductSeed[] = [
  {
    name: "Chanderi Zari Striped Silk",
    slug: "chanderi-zari-striped-silk",
    description: "Featherlight Chanderi pit-loom silk with fine gold zari stripes along the selvedge.",
    categorySlug: "silk",
    collectionSlugs: ["festive-edit"],
    workType: "Woven",
    composition: "Pure Mulberry Silk & Tested Zari",
    width: '44"',
    care: "Dry clean only",
    origin: "Chanderi, Madhya Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 245000,
    mrpPaise: 280000,
    gstPercent: 5,
    sku: "IC-CH-001",
    tags: ["chanderi", "zari", "silk"],
    isFeatured: true,
    variants: [
      { colourName: "Alabaster Ivory", colourHex: "#F4EFE6", sku: "IC-CH-001-IVR", stockQty: 18 },
      { colourName: "Terracotta Rose", colourHex: "#9C4A2D", sku: "IC-CH-001-TER", stockQty: 4 },
    ],
  },
  {
    name: "Banarasi Katan Floral Brocade",
    slug: "banarasi-katan-floral-brocade",
    description: "Dense hand-knotted kadhua brocade with traditional floral vines.",
    categorySlug: "silk",
    collectionSlugs: ["wedding-edit", "festive-edit"],
    workType: "Woven",
    composition: "100% Pure Katan Silk",
    width: '45"',
    care: "Dry clean only",
    origin: "Varanasi, Uttar Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 480000,
    mrpPaise: 540000,
    gstPercent: 5,
    sku: "IC-BN-002",
    tags: ["banarasi", "katan", "bridal"],
    isFeatured: true,
    variants: [
      { colourName: "Heritage Cypress", colourHex: "#1F3B33", sku: "IC-BN-002-CYP", stockQty: 12 },
      { colourName: "Obsidian Zari", colourHex: "#1E2421", sku: "IC-BN-002-OBS", stockQty: 2 },
    ],
  },
  {
    name: "Unbleached Organic Khadi Mulmul",
    slug: "unbleached-organic-khadi-mulmul",
    description: "Soft handspun Kala cotton muslin finished without optical brighteners.",
    categorySlug: "cotton-mulmul",
    collectionSlugs: ["everyday-handloom"],
    workType: "Plain",
    composition: "100% Organic Kala Cotton",
    width: '48"',
    care: "Cold gentle hand wash",
    origin: "Bhujodi, Gujarat",
    saleUnit: "metre",
    minOrderQty: 1.5,
    orderStep: 0.5,
    pricePaise: 98000,
    gstPercent: 5,
    sku: "IC-ML-003",
    tags: ["mulmul", "khadi", "organic"],
    isFeatured: true,
    variants: [
      { colourName: "Raw Ecru", colourHex: "#EAE4D8", sku: "IC-ML-003-ECR", stockQty: 34 },
    ],
  },
  {
    name: "Maheshwari Temple Border Weave",
    slug: "maheshwari-temple-border-weave",
    description: "Crisp cotton-silk weave with reversible bugdi temple borders.",
    categorySlug: "linen-cotton-silk",
    collectionSlugs: ["everyday-handloom", "festive-edit"],
    workType: "Woven",
    composition: "65% Cotton · 35% Mulberry Silk",
    width: '44"',
    care: "Dry clean first wash",
    origin: "Maheshwar, Madhya Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 185000,
    mrpPaise: 210000,
    gstPercent: 5,
    sku: "IC-MH-004",
    tags: ["maheshwari", "cotton-silk"],
    isFeatured: false,
    variants: [
      { colourName: "Warm Taupe", colourHex: "#8C7D70", sku: "IC-MH-004-TPE", stockQty: 22 },
      { colourName: "Sage Leaf", colourHex: "#5D7366", sku: "IC-MH-004-SAG", stockQty: 0 },
    ],
  },
  {
    name: "Pure Viscose Chikankari Georgette",
    slug: "pure-viscose-chikankari-georgette",
    description: "Fluid hand-embroidered shadow-work georgette for summer kurtas.",
    categorySlug: "georgette",
    collectionSlugs: ["festive-edit"],
    workType: "Embroidered",
    composition: "100% Pure Viscose Georgette",
    width: '42"',
    care: "Dry clean only",
    origin: "Lucknow, Uttar Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 220000,
    mrpPaise: 260000,
    gstPercent: 5,
    sku: "IC-GG-005",
    tags: ["georgette", "chikankari", "embroidered"],
    isFeatured: true,
    variants: [
      { colourName: "Porcelain White", colourHex: "#F8F7F4", sku: "IC-GG-005-WHT", stockQty: 15 },
      { colourName: "Dusty Blush", colourHex: "#D6ACA4", sku: "IC-GG-005-BLS", stockQty: 3 },
    ],
  },
  {
    name: "Chanderi Tissue Gold Border Dupatta",
    slug: "chanderi-tissue-gold-border-dupatta",
    description: "Finished 2.5m handwoven tissue dupatta with hand-knotted tassels.",
    categorySlug: "organza-tissue",
    collectionSlugs: ["wedding-edit", "festive-edit"],
    workType: "Woven",
    composition: "Mulberry Silk & Zari Tissue",
    width: '36" x 2.5m',
    care: "Dry clean only",
    origin: "Chanderi, Madhya Pradesh",
    saleUnit: "piece",
    minOrderQty: 1,
    orderStep: 1,
    pricePaise: 620000,
    mrpPaise: 690000,
    gstPercent: 5,
    sku: "IC-DP-006",
    tags: ["dupatta", "tissue", "bridal"],
    isFeatured: true,
    variants: [
      { colourName: "Pale Champagne", colourHex: "#E8D8B9", sku: "IC-DP-006-CHM", stockQty: 6 },
    ],
  },
  {
    name: "Bagru Hand-Block Printed Mulmul",
    slug: "bagru-hand-block-printed-mulmul",
    description: "Natural indigo and madder dabu block print on featherlight cotton.",
    categorySlug: "cotton-mulmul",
    collectionSlugs: ["everyday-handloom"],
    workType: "Printed",
    composition: "100% Combed Cotton Mulmul",
    width: '44"',
    care: "Cold hand wash separately",
    origin: "Bagru, Rajasthan",
    saleUnit: "metre",
    minOrderQty: 1.5,
    orderStep: 0.5,
    pricePaise: 76000,
    gstPercent: 5,
    sku: "IC-BG-007",
    tags: ["bagru", "block-print", "cotton"],
    isFeatured: false,
    variants: [
      { colourName: "Madder Indigo", colourHex: "#2F4554", sku: "IC-BG-007-IND", stockQty: 26 },
    ],
  },
  {
    name: "Zari Edged Handloom Linen",
    slug: "zari-edged-handloom-linen",
    description: "80-lea breathable Bhagalpuri linen finished with a subtle metallic border.",
    categorySlug: "linen-cotton-silk",
    collectionSlugs: ["everyday-handloom"],
    workType: "Plain",
    composition: "100% Pure Linen",
    width: '45"',
    care: "Gentle cold wash",
    origin: "Bhagalpur, Bihar",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 165000,
    gstPercent: 5,
    sku: "IC-LN-008",
    tags: ["linen", "bhagalpuri"],
    isFeatured: false,
    variants: [
      { colourName: "Oatmeal Stone", colourHex: "#D5CEC2", sku: "IC-LN-008-OAT", stockQty: 19 },
    ],
  },
  {
    name: "Mukaish Handwork Pure Georgette",
    slug: "mukaish-handwork-pure-georgette",
    description: "Hand-twisted silver-gold badla dots worked across pure silk georgette.",
    categorySlug: "georgette",
    collectionSlugs: ["wedding-edit"],
    workType: "Handwork",
    composition: "100% Pure Silk Georgette",
    width: '44"',
    care: "Dry clean only",
    origin: "Lucknow, Uttar Pradesh",
    saleUnit: "metre",
    minOrderQty: 1,
    orderStep: 0.5,
    pricePaise: 340000,
    mrpPaise: 390000,
    gstPercent: 5,
    sku: "IC-MK-009",
    tags: ["mukaish", "georgette", "handwork"],
    isFeatured: false,
    variants: [
      { colourName: "Deep Emerald", colourHex: "#1E4638", sku: "IC-MK-009-EMR", stockQty: 9 },
    ],
  },
  {
    name: "Kora Silk Organza Unstitched Suit Set",
    slug: "kora-silk-organza-suit-set",
    description: "Complete 3-piece unstitched set: 2.5m kurta, 2.5m bottom & 2.5m organza dupatta.",
    categorySlug: "organza-tissue",
    collectionSlugs: ["wedding-edit", "festive-edit"],
    workType: "Embroidered",
    composition: "Pure Kora Silk Organza & Shantoon",
    width: "3-Piece Unstitched Set",
    care: "Dry clean only",
    origin: "Jaipur, Rajasthan",
    saleUnit: "set",
    minOrderQty: 1,
    orderStep: 1,
    pricePaise: 850000,
    mrpPaise: 960000,
    gstPercent: 5,
    sku: "IC-ST-010",
    tags: ["suit-set", "organza", "festive"],
    isFeatured: true,
    variants: [
      { colourName: "Madder Terracotta", colourHex: "#9C4A2D", sku: "IC-ST-010-TER", stockQty: 5 },
    ],
  },
];

async function runSeed(): Promise<void> {
  if (env.NODE_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run seed:catalogue in production environment");
  }

  if (process.env.SEED_DEMO_MODE !== "true") {
    throw new Error(
      "Refusing to run seed:catalogue without explicit SEED_DEMO_MODE=true"
    );
  }

  if (!env.MONGO_URI) {
    throw new Error("MONGO_URI is required to run seed:catalogue");
  }

  await connectDB(env.MONGO_URI);

  const categoryMap = new Map<string, mongoose.Types.ObjectId>();
  for (const cat of SAMPLE_CATEGORIES) {
    const doc = await Category.findOneAndUpdate(
      { slug: cat.slug },
      {
        $setOnInsert: {
          name: cat.name,
          slug: cat.slug,
          sortOrder: cat.sortOrder,
          isActive: true,
        },
      },
      { upsert: true, new: true }
    );
    categoryMap.set(cat.slug, doc._id);
  }

  const collectionMap = new Map<string, mongoose.Types.ObjectId>();
  for (const col of SAMPLE_COLLECTIONS) {
    const doc = await CollectionModel.findOneAndUpdate(
      { slug: col.slug },
      {
        $setOnInsert: {
          name: col.name,
          slug: col.slug,
          description: col.description,
          isActive: true,
        },
      },
      { upsert: true, new: true }
    );
    collectionMap.set(col.slug, doc._id);
  }

  let createdCount = 0;
  let skippedCount = 0;

  for (const item of SAMPLE_PRODUCTS) {
    const existing = await Product.findOne({
      $or: [{ slug: item.slug }, { sku: item.sku }],
    });
    if (existing) {
      skippedCount += 1;
      continue;
    }

    const categoryId = categoryMap.get(item.categorySlug);
    if (!categoryId) {
      throw new Error(`Missing seeded category: ${item.categorySlug}`);
    }

    const collectionIds = item.collectionSlugs
      .map((s) => collectionMap.get(s))
      .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

    await Product.create({
      name: item.name,
      slug: item.slug,
      description: item.description,
      category: categoryId,
      collections: collectionIds,
      workType: item.workType,
      composition: item.composition,
      width: item.width,
      care: item.care,
      origin: item.origin,
      saleUnit: item.saleUnit,
      minOrderQty: item.minOrderQty,
      orderStep: item.orderStep,
      pricePaise: item.pricePaise,
      mrpPaise: item.mrpPaise ?? null,
      gstPercent: item.gstPercent,
      sku: item.sku,
      variants: item.variants.map((variant) => ({
        _id: new mongoose.Types.ObjectId(),
        colourName: variant.colourName,
        colourHex: variant.colourHex,
        sku: variant.sku,
        stockQty: variant.stockQty,
        images: [],
      })),
      tags: item.tags,
      isActive: true,
      isFeatured: item.isFeatured,
      isArchived: false,
    });
    createdCount += 1;
  }

  console.log(
    `Catalogue seed complete: ${SAMPLE_CATEGORIES.length} categories, ${SAMPLE_COLLECTIONS.length} collections, ${createdCount} products created, ${skippedCount} existing skipped.`
  );

  await mongoose.disconnect();
}

runSeed().catch((err: unknown) => {
  console.error("Catalogue seed failed:", err);
  process.exit(1);
});
