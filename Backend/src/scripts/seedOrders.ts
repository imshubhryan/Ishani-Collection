import mongoose from "mongoose";
import { connectDB } from "../config/db";
import { env } from "../config/env";
import {
  Order,
  type OrderStatus,
  type PaymentMethod,
  type PaymentStatus,
} from "../models/order.model";
import { Product } from "../models/product.model";
import { UserModel } from "../models/user.model";

const SAMPLE_ORDERS: Array<{
  orderNumber: string;
  customerName: string;
  phone: string;
  city: string;
  state: string;
  pincode: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  method: PaymentMethod;
  daysAgo: number;
  qty: number;
  productIndex: number;
}> = [
  { orderNumber: "IC-2026-1001", customerName: "Ananya Verma", phone: "9811042001", city: "New Delhi", state: "Delhi", pincode: "110003", status: "delivered", paymentStatus: "paid", method: "upi", daysAgo: 12, qty: 2.5, productIndex: 0 },
  { orderNumber: "IC-2026-1002", customerName: "Meera Kapoor", phone: "9820153002", city: "Mumbai", state: "Maharashtra", pincode: "400001", status: "delivered", paymentStatus: "paid", method: "card", daysAgo: 10, qty: 3, productIndex: 1 },
  { orderNumber: "IC-2026-1003", customerName: "Kavya Nair", phone: "9845064003", city: "Bengaluru", state: "Karnataka", pincode: "560001", status: "shipped", paymentStatus: "paid", method: "razorpay", daysAgo: 6, qty: 2, productIndex: 2 },
  { orderNumber: "IC-2026-1004", customerName: "Rhea Singhania", phone: "9830075004", city: "Kolkata", state: "West Bengal", pincode: "700016", status: "packed", paymentStatus: "paid", method: "upi", daysAgo: 5, qty: 2.5, productIndex: 3 },
  { orderNumber: "IC-2026-1005", customerName: "Ishita Joshi", phone: "9811286005", city: "Jaipur", state: "Rajasthan", pincode: "302001", status: "paid", paymentStatus: "paid", method: "netbanking", daysAgo: 4, qty: 1, productIndex: 5 },
  { orderNumber: "IC-2026-1006", customerName: "Divya Menon", phone: "9840197006", city: "Chennai", state: "Tamil Nadu", pincode: "600006", status: "created", paymentStatus: "pending", method: "cod", daysAgo: 3, qty: 2, productIndex: 4 },
  { orderNumber: "IC-2026-1007", customerName: "Nandini Kulkarni", phone: "9822018007", city: "Pune", state: "Maharashtra", pincode: "411004", status: "cancelled", paymentStatus: "refunded", method: "upi", daysAgo: 8, qty: 1.5, productIndex: 0 },
  { orderNumber: "IC-2026-1008", customerName: "Sanya Malhotra", phone: "9810429008", city: "Gurugram", state: "Haryana", pincode: "122002", status: "return_requested", paymentStatus: "paid", method: "card", daysAgo: 7, qty: 2, productIndex: 1 },
  { orderNumber: "IC-2026-1009", customerName: "Tanya Bedi", phone: "9818031009", city: "Chandigarh", state: "Punjab", pincode: "160017", status: "returned", paymentStatus: "refunded", method: "razorpay", daysAgo: 14, qty: 1, productIndex: 9 },
  { orderNumber: "IC-2026-1010", customerName: "Priya Deshmukh", phone: "9823042010", city: "Nagpur", state: "Maharashtra", pincode: "440001", status: "delivered", paymentStatus: "paid", method: "upi", daysAgo: 2, qty: 4, productIndex: 6 },
  { orderNumber: "IC-2026-1011", customerName: "Aditi Sharma", phone: "9811553011", city: "Noida", state: "Uttar Pradesh", pincode: "201301", status: "shipped", paymentStatus: "paid", method: "card", daysAgo: 1, qty: 2.5, productIndex: 7 },
  { orderNumber: "IC-2026-1012", customerName: "Shruti Iyer", phone: "9845164012", city: "Hyderabad", state: "Telangana", pincode: "500034", status: "paid", paymentStatus: "paid", method: "upi", daysAgo: 1, qty: 2, productIndex: 8 },
  { orderNumber: "IC-2026-1013", customerName: "NehaChauhan", phone: "9899075013", city: "Lucknow", state: "Uttar Pradesh", pincode: "226001", status: "packed", paymentStatus: "paid", method: "razorpay", daysAgo: 0, qty: 3, productIndex: 0 },
  { orderNumber: "IC-2026-1014", customerName: "Pooja Rao", phone: "9848086014", city: "Bhopal", state: "Madhya Pradesh", pincode: "462001", status: "paid", paymentStatus: "paid", method: "upi", daysAgo: 0, qty: 1.5, productIndex: 4 },
  { orderNumber: "IC-2026-1015", customerName: "Aarti Agarwal", phone: "9810997015", city: "Indore", state: "Madhya Pradesh", pincode: "452001", status: "created", paymentStatus: "pending", method: "cod", daysAgo: 0, qty: 2, productIndex: 2 },
];

async function runSeed(): Promise<void> {
  if (env.NODE_ENV === "production" || process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run seed:orders in production environment");
  }

  if (process.env.SEED_DEMO_MODE !== "true") {
    throw new Error(
      "Refusing to run seed:orders without explicit SEED_DEMO_MODE=true"
    );
  }

  const demoUserEmail = process.env.SEED_DEMO_USER_EMAIL?.trim().toLowerCase();
  if (!demoUserEmail) {
    throw new Error(
      "SEED_DEMO_USER_EMAIL is required to assign demo orders to a designated demo customer"
    );
  }

  if (!env.MONGO_URI) {
    throw new Error("MONGO_URI is required to run seed:orders");
  }

  await connectDB(env.MONGO_URI);

  const demoUser = await UserModel.findOne({
    email: demoUserEmail,
    role: "user",
    isActive: true,
  }).select("_id email role");
  if (!demoUser) {
    throw new Error(
      `Designated demo customer (${demoUserEmail}) not found as an active 'user'. Refusing to create or modify users.`
    );
  }

  const products = await Product.find({ isArchived: false, isActive: true }).sort({
    sku: 1,
  });
  if (products.length === 0) {
    throw new Error(
      "No active catalogue products found. Run seed:catalogue with SEED_DEMO_MODE=true first."
    );
  }

  const fallbackUserId = demoUser._id;

  let created = 0;
  let skipped = 0;

  for (const spec of SAMPLE_ORDERS) {
    const existing = await Order.findOne({ orderNumber: spec.orderNumber });
    if (existing) {
      skipped += 1;
      continue;
    }

    const product = products[spec.productIndex % products.length];
    if (!product) continue;
    const variant = product.variants[0];
    if (!variant) continue;

    const linePaise = Math.round(product.pricePaise * spec.qty);
    const shippingPaise = linePaise >= 500000 ? 0 : 18000;
    const taxPaise = Math.round((linePaise * product.gstPercent) / 100);
    const totalPaise = linePaise + shippingPaise;
    const createdAt = new Date(Date.now() - spec.daysAgo * 24 * 60 * 60 * 1000);

    await Order.create({
      orderNumber: spec.orderNumber,
      userId: fallbackUserId,
      items: [
        {
          productId: product._id,
          variantId: variant._id,
          name: product.name,
          colour: variant.colourName,
          image: variant.images[0]?.url ?? "",
          unit: product.saleUnit,
          quantity: spec.qty,
          unitPricePaise: product.pricePaise,
          linePaise,
        },
      ],
      shippingAddress: {
        fullName: spec.customerName,
        phone: spec.phone,
        line1: "42 Heritage Residency",
        line2: "Near Craft Guild",
        city: spec.city,
        state: spec.state,
        pincode: spec.pincode,
        country: "India",
      },
      subtotalPaise: linePaise,
      shippingPaise,
      discountPaise: 0,
      taxPaise,
      totalPaise,
      couponCode: null,
      payment: {
        method: spec.method,
        status: spec.paymentStatus,
        gatewayOrderId: `GW-ORD-${spec.orderNumber}`,
        gatewayPaymentId:
          spec.paymentStatus === "paid" || spec.paymentStatus === "refunded"
            ? `GW-PAY-${spec.orderNumber}`
            : "",
        refundedPaise: spec.paymentStatus === "refunded" ? totalPaise : 0,
      },
      status: spec.status,
      statusHistory: [
        {
          status: "created",
          note: "Order placed",
          adminId: null,
          at: createdAt,
        },
        ...(spec.status !== "created"
          ? [
              {
                status: spec.status,
                note: `Seeded in ${spec.status} state`,
                adminId: null,
                at: new Date(createdAt.getTime() + 3600000),
              },
            ]
          : []),
      ],
      tracking:
        spec.status === "shipped" || spec.status === "delivered"
          ? {
              courier: "BlueDart Express",
              trackingNumber: `BD-${spec.orderNumber}`,
              trackingUrl: `https://www.bluedart.com/track/${spec.orderNumber}`,
            }
          : { courier: "", trackingNumber: "", trackingUrl: "" },
      notes: "",
      createdAt,
      updatedAt: createdAt,
    });
    created += 1;
  }

  console.log(
    `Orders seed complete: ${created} created, ${skipped} existing skipped.`
  );
  await mongoose.disconnect();
}

runSeed().catch((err: unknown) => {
  console.error("Orders seed failed:", err);
  process.exit(1);
});
