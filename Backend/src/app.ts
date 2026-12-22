import fs from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { env, getAllowedCorsOrigins } from "./config/env";
import { adminOrderController } from "./controllers/adminOrder.controller";
import { paymentController } from "./controllers/payment.controller";
import { publicController } from "./controllers/public.controller";
import { ensureCsrfCookie, requireCsrf } from "./middlewares/csrf.middleware";
import { errorHandler } from "./middlewares/errorHandler";
import accountRouter from "./routes/account.routes";
import adminRouter from "./routes/admin.routes";
import authRouter from "./routes/auth.routes";
import healthRouter from "./routes/health.routes";
import publicRouter from "./routes/public.routes";
import returnExchangeRouter from "./routes/returnExchange.routes";

const app = express();
app.set("trust proxy", 1);

const wsConnectSources =
  env.NODE_ENV === "production" ? ["wss:"] : ["ws:", "wss:"];

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          "https://accounts.google.com",
          "https://checkout.razorpay.com",
        ],
        styleSrc: [
          "'self'",
          "'unsafe-inline'",
          "https://accounts.google.com",
          "https://fonts.googleapis.com",
        ],
        fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
        imgSrc: [
          "'self'",
          "data:",
          "blob:",
          "https://res.cloudinary.com",
          "https://lh3.googleusercontent.com",
          "https://*.razorpay.com",
        ],
        connectSrc: [
          "'self'",
          ...wsConnectSources,
          "https://accounts.google.com",
          "https://api.razorpay.com",
          "https://lumberjack.razorpay.com",
          "https://checkout.razorpay.com",
        ],
        frameSrc: [
          "'self'",
          "https://accounts.google.com",
          "https://api.razorpay.com",
          "https://checkout.razorpay.com",
        ],
        formAction: ["'self'", "https://api.razorpay.com"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
  })
);
app.use((req: Request, res: Response, next: NextFunction): void => {
  const origin = req.headers.origin;
  if (origin && getAllowedCorsOrigins().has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,X-CSRF-Token");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.sendStatus(204);
    return;
  }
  next();
});
// Razorpay webhook requires the exact raw body for HMAC SHA256 signature verification
app.post(
  "/api/webhooks/razorpay",
  express.raw({ type: "application/json", limit: "256kb" }),
  paymentController.handleRazorpayWebhook
);
// Shiprocket Lite webhook authenticates via x-api-key header
app.post(
  "/api/webhooks/shiprocket",
  express.json({ limit: "256kb" }),
  adminOrderController.handleShiprocketWebhook
);

// Admin CMS & catalogue endpoints support larger JSON payloads (still auth + role protected)
app.use("/api/admin", express.json({ limit: "512kb" }));
app.use(express.json({ limit: "16kb" }));
app.use(cookieParser());
app.use(ensureCsrfCookie);
app.use(requireCsrf);

app.get("/sitemap.xml", publicController.getSitemap);
app.use("/api", healthRouter);
app.use("/api/auth", authRouter);
app.use("/api/account", accountRouter);
app.use("/api/admin", adminRouter);
app.use("/api/public", publicRouter);
app.use("/api/return-exchange", returnExchangeRouter);

// Unknown /api/* routes must always return JSON 404, never the React SPA shell
app.use("/api", (_req: Request, res: Response): void => {
  res.status(404).json({
    message: "API endpoint not found",
    code: "NOT_FOUND",
  });
});

// Resolve Backend/dist whether running via tsx (src/) or compiled JS (dist/src/)
const backendRoot =
  path.basename(path.resolve(__dirname, "..")) === "dist"
    ? path.resolve(__dirname, "..", "..")
    : path.resolve(__dirname, "..");
const frontendDistDir = path.resolve(backendRoot, "dist");
const frontendAssetsDir = path.join(frontendDistDir, "assets");
const frontendIndexPath = path.join(frontendDistDir, "index.html");

// Prevent exposing compiled backend files located in Backend/dist
app.use((req: Request, res: Response, next: NextFunction): void => {
  if (
    req.path === "/server.js" ||
    req.path === "/server.js.map" ||
    req.path === "/server.d.ts" ||
    req.path === "/src" ||
    req.path.startsWith("/src/")
  ) {
    res.status(404).json({ message: "Not Found", code: "NOT_FOUND" });
    return;
  }
  next();
});

// Serve hashed Vite assets with long-term immutable caching
app.use(
  "/assets",
  express.static(frontendAssetsDir, {
    index: false,
    maxAge: "1y",
    immutable: true,
  })
);
app.use("/assets", (_req: Request, res: Response): void => {
  res.status(404).json({ message: "Asset not found", code: "NOT_FOUND" });
});

// Serve root-level static files (favicon, manifest, robots.txt, etc.)
app.use(
  express.static(frontendDistDir, {
    index: false,
    maxAge: "1h",
  })
);

// React Router SPA fallback for frontend navigation routes only
app.get(/.*/, (req: Request, res: Response, next: NextFunction): void => {
  if (
    req.path === "/api" ||
    req.path.startsWith("/api/") ||
    req.path === "/socket.io" ||
    req.path.startsWith("/socket.io/") ||
    req.path === "/assets" ||
    req.path.startsWith("/assets/") ||
    path.posix.extname(req.path) !== ""
  ) {
    next();
    return;
  }

  if (!fs.existsSync(frontendIndexPath)) {
    next();
    return;
  }

  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(frontendIndexPath, (err) => {
    if (err) {
      next(err);
    }
  });
});

app.use((_req: Request, res: Response): void => {
  res.status(404).json({
    message: "Resource not found",
    code: "NOT_FOUND",
  });
});

app.use(errorHandler);

export default app;
