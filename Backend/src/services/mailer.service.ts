import crypto from "node:crypto";
import mongoose from "mongoose";
import { Resend } from "resend";
import { env } from "../config/env";
import { EmailDispatchLog } from "../models/emailDispatchLog.model";
import { Settings } from "../models/settings.model";

interface EmailTemplatePayload {
  to: string;
  subject: string;
  text: string;
  html: string;
  eventKey?: string;
}

export interface OrderEmailItem {
  name: string;
  colour?: string;
  unit: string;
  quantity: number;
  unitPricePaise: number;
  linePaise: number;
}

export interface ResendSendResponse {
  data: { id: string } | null;
  error: { message: string; name?: string; statusCode?: number | null } | null;
}

export interface ResendLikeClient {
  emails: {
    send(
      payload: {
        from: string;
        to: string | string[];
        subject: string;
        text?: string;
        html: string;
      },
      options?: { idempotencyKey?: string }
    ): Promise<ResendSendResponse>;
  };
}

const MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 250;
const MAX_DISPATCHED_KEYS = 2000;
const PENDING_LEASE_MS = 2 * 60 * 1000;
const TRANSIENT_ERROR_CODES = new Set([
  "ETIMEDOUT",
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
  "ENOTFOUND",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
]);

let cachedResendClient: ResendLikeClient | null = null;
let cachedApiKey = "";
let retryBaseDelayMs = DEFAULT_BASE_DELAY_MS;
const dispatchedEventKeys = new Set<string>();

const recordDispatchedEventKey = (eventKey: string): void => {
  if (dispatchedEventKeys.size >= MAX_DISPATCHED_KEYS) {
    const first = dispatchedEventKeys.values().next().value;
    if (first) {
      dispatchedEventKeys.delete(first);
    }
  }
  dispatchedEventKeys.add(eventKey);
};

export const clearDispatchedEmailKeysForTests = (): void => {
  dispatchedEventKeys.clear();
};

export const clearLowStockAlertDedupe = (
  productId: string,
  variantId: string
): void => {
  dispatchedEventKeys.delete(`low-stock:${productId}:${variantId}`);
};

const getApiKey = (): string =>
  (process.env.RESEND_API_KEY ?? env.RESEND_API_KEY ?? "").trim();

export const getConfiguredEmailFrom = (): string => {
  const from =
    process.env.EMAIL_FROM?.trim() ||
    process.env.MAIL_FROM?.trim() ||
    env.EMAIL_FROM ||
    env.MAIL_FROM;
  return from.trim();
};

export const getConfiguredAdminEmail = (): string =>
  (process.env.ADMIN_EMAIL?.trim() || env.ADMIN_EMAIL || "").trim();

export const resolveAdminRecipientEmail = async (): Promise<string> => {
  const configured = getConfiguredAdminEmail();
  if (configured && isValidEmailAddress(configured)) {
    return configured;
  }
  try {
    const settings = await Settings.findOne({}).select("supportEmail").lean();
    const supportEmail = settings?.supportEmail?.trim() || "";
    if (
      supportEmail &&
      isValidEmailAddress(supportEmail) &&
      !supportEmail.endsWith(".local")
    ) {
      return supportEmail;
    }
  } catch {
    // Ignore DB lookup failure when resolving fallback admin email
  }
  console.error(
    "[MailerService] Admin email alert skipped: neither ADMIN_EMAIL nor Settings.supportEmail is configured."
  );
  return "";
};

export const isAdminNewCustomerEmailEnabled = (): boolean => {
  const raw = process.env.ADMIN_NEW_CUSTOMER_EMAIL_ENABLED;
  if (raw !== undefined) {
    return raw.trim().toLowerCase() !== "false";
  }
  return env.ADMIN_NEW_CUSTOMER_EMAIL_ENABLED;
};

const getClientUrl = (): string => {
  const resolved = (
    process.env.CLIENT_URL?.trim() ||
    env.CLIENT_URL ||
    "http://localhost:5173"
  ).replace(/\/+$/, "");
  const nodeEnv = process.env.NODE_ENV ?? env.NODE_ENV;
  if (
    nodeEnv === "production" &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(resolved)
  ) {
    console.error(
      "[MailerService] CLIENT_URL points to localhost in production; email CTA links will be invalid."
    );
  }
  return resolved;
};

const isValidEmailAddress = (value: string): boolean =>
  /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value.trim());

const isValidEmailFrom = (from: string): boolean => {
  if (!from) return false;
  const angleMatch = /^[^<>]+<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>$/.exec(from);
  if (angleMatch) return true;
  return isValidEmailAddress(from);
};

const getResendClient = (): ResendLikeClient => {
  if (cachedResendClient) {
    return cachedResendClient;
  }
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is missing");
  }
  if (cachedApiKey !== apiKey) {
    cachedResendClient = new Resend(apiKey) as unknown as ResendLikeClient;
    cachedApiKey = apiKey;
  }
  return cachedResendClient!;
};

export const setResendClientForTests = (
  client: ResendLikeClient | null,
  baseDelayMs = DEFAULT_BASE_DELAY_MS
): void => {
  cachedResendClient = client;
  cachedApiKey = "";
  retryBaseDelayMs = baseDelayMs;
};

export const isTransientResendError = (
  statusCode?: number | null,
  err?: unknown
): boolean => {
  if (typeof statusCode === "number") {
    if (statusCode === 429 || statusCode >= 500) {
      return true;
    }
    if (statusCode >= 400 && statusCode < 500) {
      return false;
    }
  }

  if (err && typeof err === "object") {
    const code = "code" in err ? String((err as { code?: unknown }).code) : "";
    if (TRANSIENT_ERROR_CODES.has(code)) {
      return true;
    }
    const name = "name" in err ? String((err as { name?: unknown }).name) : "";
    const message =
      "message" in err ? String((err as { message?: unknown }).message) : "";
    if (
      name === "AbortError" ||
      /fetch failed|network|timeout|rate_limit/i.test(message)
    ) {
      return true;
    }
  }
  return false;
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

class NonTransientResendError extends Error {}

const isDuplicateKeyError = (err: unknown): boolean =>
  Boolean(
    err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: unknown }).code === 11000
  );

/**
 * Atomically acquires a single-winner dispatch lease for `eventKey`.
 * Returns true if this caller owns the lease and should send; false if already sent or in-flight.
 */
const acquireEmailDispatchLease = async (
  eventKey: string,
  subject: string
): Promise<boolean> => {
  const truncatedSubject = subject.slice(0, 240);
  const staleBefore = new Date(Date.now() - PENDING_LEASE_MS);

  // 1. Atomically reclaim an existing failed or stale-pending (>2m) record.
  const reclaimed = await EmailDispatchLog.findOneAndUpdate(
    {
      eventKey,
      $or: [
        { status: "failed" },
        { status: "pending", updatedAt: { $lt: staleBefore } },
      ],
    },
    {
      $set: { status: "pending", subject: truncatedSubject },
      $inc: { attempts: 1 },
    },
    { returnDocument: "after" }
  ).exec();

  if (reclaimed) {
    return true;
  }

  // 2. Otherwise insert a new pending record; E11000 means another caller already owns/sent it.
  try {
    await EmailDispatchLog.create({
      eventKey,
      subject: truncatedSubject,
      status: "pending",
      attempts: 1,
    });
    return true;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const existing = await EmailDispatchLog.findOne({ eventKey })
        .select("status")
        .lean();
      if (existing?.status === "sent") {
        recordDispatchedEventKey(eventKey);
      }
      return false;
    }
    throw err;
  }
};

export const sendEmail = async (
  payload: EmailTemplatePayload
): Promise<{ id: string } | null> => {
  if (payload.eventKey && dispatchedEventKeys.has(payload.eventKey)) {
    return null;
  }

  const apiKey = getApiKey();
  const from = getConfiguredEmailFrom();
  const nodeEnv = process.env.NODE_ENV ?? env.NODE_ENV;

  if (!apiKey && !cachedResendClient) {
    if (nodeEnv === "development" || nodeEnv === "test") {
      console.info(
        `[DEV MAILER] Resend API key not set; skipping network send for "${payload.subject}".`
      );
      if (payload.eventKey) {
        recordDispatchedEventKey(payload.eventKey);
      }
      return null;
    }
    throw new Error("RESEND_API_KEY configuration is missing");
  }

  if (!isValidEmailFrom(from)) {
    throw new Error("EMAIL_FROM configuration is invalid or missing");
  }

  if (!isValidEmailAddress(payload.to)) {
    throw new NonTransientResendError("Resend API error: Invalid recipient");
  }

  const usePersistentDedupe =
    Boolean(payload.eventKey) && mongoose.connection.readyState === 1;

  if (usePersistentDedupe && payload.eventKey) {
    const acquired = await acquireEmailDispatchLease(
      payload.eventKey,
      payload.subject
    );
    if (!acquired) {
      return null;
    }
  }

  const client = getResendClient();
  const idempotencyKey = payload.eventKey
    ? `ishani-${crypto
        .createHash("sha256")
        .update(`${payload.eventKey}|${from}|${payload.to}`)
        .digest("hex")
        .slice(0, 32)}`
    : `ishani-${crypto.randomUUID()}`;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await client.emails.send(
        {
          from,
          to: payload.to,
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
        },
        { idempotencyKey }
      );

      if (response.data?.id) {
        if (payload.eventKey) {
          recordDispatchedEventKey(payload.eventKey);
          if (usePersistentDedupe) {
            await EmailDispatchLog.updateOne(
              { eventKey: payload.eventKey },
              {
                $set: {
                  status: "sent",
                  providerMessageId: response.data.id,
                  lastError: "",
                  sentAt: new Date(),
                },
              }
            ).catch((dbErr) => {
              console.error(
                "[MailerService] Failed to persist EmailDispatchLog sent status:",
                {
                  eventKey: payload.eventKey,
                  providerMessageId: response.data?.id,
                  error: dbErr instanceof Error ? dbErr.message : String(dbErr),
                }
              );
            });
          }
        }
        return { id: response.data.id };
      }

      const apiErr = response.error;
      const errMessage = apiErr?.message || "Resend email delivery failed";
      const statusCode = apiErr?.statusCode ?? null;

      if (
        attempt < MAX_RETRIES &&
        isTransientResendError(statusCode, apiErr)
      ) {
        await sleep(retryBaseDelayMs * 2 ** attempt);
        continue;
      }

      throw new NonTransientResendError(`Resend API error: ${errMessage}`);
    } catch (err) {
      if (
        !(err instanceof NonTransientResendError) &&
        attempt < MAX_RETRIES &&
        isTransientResendError(undefined, err)
      ) {
        await sleep(retryBaseDelayMs * 2 ** attempt);
        continue;
      }
      const message =
        err instanceof Error ? err.message : "Unexpected Resend failure";
      if (usePersistentDedupe && payload.eventKey) {
        await EmailDispatchLog.updateOne(
          { eventKey: payload.eventKey, status: { $ne: "sent" } },
          {
            $set: {
              status: "failed",
              lastError: message.slice(0, 500),
            },
          }
        ).catch(() => {});
      }
      console.error("[MailerService] Email delivery failed:", {
        subject: payload.subject,
        eventKey: payload.eventKey,
        error: message,
      });
      throw err instanceof Error ? err : new Error(message);
    }
  }

  return null;
};

const escapeHtml = (input: string): string =>
  input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const formatInr = (paise: number): string =>
  `Rs. ${(paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;

const renderAtelierEmailLayout = (params: {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): string => {
  const clientUrl = getClientUrl();
  const ctaBlock =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin: 24px 0 8px;">
          <a href="${escapeHtml(params.ctaUrl)}" style="display: inline-block; background: #1C1917; color: #FAF7F2; text-decoration: none; font-family: 'Montserrat', Arial, sans-serif; font-size: 12px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase; padding: 13px 22px; border-radius: 4px;">
            ${escapeHtml(params.ctaLabel)}
          </a>
        </div>`
      : "";

  return `
<!doctype html>
<html lang="en">
  <body style="margin: 0; padding: 0; background-color: #FAF7F2; color: #1C1917;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #FAF7F2; padding: 28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 580px; background-color: #FFFFFF; border: 1px solid #E7E5E4; border-radius: 6px; overflow: hidden;">
            <tr>
              <td style="padding: 22px 26px; border-bottom: 1px solid #E7E5E4; background-color: #FAF7F2;">
                <p style="margin: 0 0 4px; font-family: Arial, sans-serif; font-size: 11px; letter-spacing: 1.5px; text-transform: uppercase; color: #A16207; font-weight: 600;">
                  ${escapeHtml(params.eyebrow)}
                </p>
                <h1 style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 24px; font-weight: 500; color: #1C1917; line-height: 1.25;">
                  Ishani Collection
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding: 26px;">
                <h2 style="margin: 0 0 14px; font-family: Georgia, 'Times New Roman', serif; font-size: 21px; font-weight: 500; color: #1C1917;">
                  ${escapeHtml(params.heading)}
                </h2>
                <div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.65; color: #44403C;">
                  ${params.bodyHtml}
                </div>
                ${ctaBlock}
              </td>
            </tr>
            <tr>
              <td style="padding: 18px 26px; border-top: 1px solid #E7E5E4; background-color: #FAF7F2; font-family: Arial, sans-serif; font-size: 12px; line-height: 1.6; color: #57534E;">
                Need assistance? Reply to <a href="mailto:support@ishanicollection.com" style="color: #A16207; text-decoration: none;">support@ishanicollection.com</a> or visit <a href="${escapeHtml(clientUrl)}" style="color: #1C1917; text-decoration: underline;">Ishani Collection</a>.<br />
                Karigar Atelier &middot; Handloom Fabrics &amp; Heritage Weaves
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`.trim();
};

const renderOrderItemsTableHtml = (items: OrderEmailItem[]): string => {
  const rows = items
    .map(
      (item) => `
      <tr>
        <td style="padding: 10px 8px; border-bottom: 1px solid #E7E5E4;">
          <strong style="color: #1C1917;">${escapeHtml(item.name)}</strong>
          ${
            item.colour
              ? `<div style="font-size: 12px; color: #57534E;">Variant: ${escapeHtml(item.colour)}</div>`
              : ""
          }
        </td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #E7E5E4; text-align: right; white-space: nowrap;">
          ${item.quantity} ${escapeHtml(item.unit)}
        </td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #E7E5E4; text-align: right; white-space: nowrap;">
          ${formatInr(item.unitPricePaise)}
        </td>
        <td style="padding: 10px 8px; border-bottom: 1px solid #E7E5E4; text-align: right; white-space: nowrap; font-weight: 600; color: #1C1917;">
          ${formatInr(item.linePaise)}
        </td>
      </tr>`
    )
    .join("");

  return `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse: collapse; margin: 16px 0; font-size: 13px;">
    <thead>
      <tr style="background-color: #FAF7F2; color: #57534E; font-size: 11px; text-transform: uppercase; letter-spacing: 0.6px;">
        <th align="left" style="padding: 8px; border-bottom: 1px solid #E7E5E4;">Fabric / Item</th>
        <th align="right" style="padding: 8px; border-bottom: 1px solid #E7E5E4;">Qty</th>
        <th align="right" style="padding: 8px; border-bottom: 1px solid #E7E5E4;">Unit Price</th>
        <th align="right" style="padding: 8px; border-bottom: 1px solid #E7E5E4;">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`;
};

const formatOrderItemsText = (items: OrderEmailItem[]): string =>
  items
    .map(
      (item) =>
        `- ${item.name}${item.colour ? ` (${item.colour})` : ""}: ${item.quantity} ${item.unit} x ${formatInr(item.unitPricePaise)} = ${formatInr(item.linePaise)}`
    )
    .join("\n");

export const mailerService = {
  async sendVerificationOtpEmail(
    toEmail: string,
    name: string,
    otp: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const subject = "Verify your email — Ishani Collection";
    const text = [
      `Hello ${name},`,
      "",
      "Thank you for registering with Ishani Collection.",
      `Your email verification code is: ${otp}`,
      "",
      "This code will expire in 10 minutes. If you did not create an account, you can safely ignore this email.",
    ].join("\n");

    const html = `
      <div style="font-family: Georgia, serif; color: #141414; max-width: 520px; margin: 0 auto; padding: 24px;">
        <h2 style="margin-bottom: 12px;">Ishani Collection</h2>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6;">
          Hello ${safeName},<br /><br />
          Thank you for registering with Ishani Collection. Use the verification code below to verify your email address:
        </p>
        <div style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 16px; background: #f8f5ef; border: 1px solid #d4af37; text-align: center; margin: 20px 0;">
          ${otp}
        </div>
        <p style="font-family: Arial, sans-serif; font-size: 13px; color: #555555;">
          This code expires in <strong>10 minutes</strong>. If you did not request this, please ignore this email.
        </p>
      </div>
    `.trim();

    await sendEmail({ to: toEmail, subject, text, html });
  },

  async sendWelcomeEmail(
    toEmail: string,
    name: string,
    userId?: string
  ): Promise<void> {
    const clientUrl = getClientUrl();
    const safeName = escapeHtml(name);
    const subject = "Welcome to Ishani Collection — Karigar Atelier";
    const text = [
      `Hello ${name},`,
      "",
      "Welcome to Ishani Collection. Your account is now verified.",
      "Explore our curated handloom silks, organic mulmul, and artisan weaves:",
      `${clientUrl}/shop`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Welcome to the Atelier",
      heading: `Warm greetings, ${safeName}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Your Ishani Collection account is verified and ready.</p>
        <p style="margin: 0;">Explore heirloom Chanderi silks, Banarasi brocades, and breathable organic mulmul crafted by heritage weaving clusters across India.</p>
      `,
      ctaLabel: "Explore Fabrics",
      ctaUrl: `${clientUrl}/shop`,
    });

    await sendEmail({
      to: toEmail,
      subject,
      text,
      html,
      eventKey: userId ? `welcome:${userId}` : undefined,
    });
  },

  async sendPasswordResetOtpEmail(
    toEmail: string,
    name: string,
    otp: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const subject = "Reset your password — Ishani Collection";
    const text = [
      `Hello ${name},`,
      "",
      "We received a request to reset your Ishani Collection password.",
      `Your password reset code is: ${otp}`,
      "",
      "This code will expire in 10 minutes. If you did not request a password reset, you can safely ignore this email.",
    ].join("\n");

    const html = `
      <div style="font-family: Georgia, serif; color: #141414; max-width: 520px; margin: 0 auto; padding: 24px;">
        <h2 style="margin-bottom: 12px;">Ishani Collection</h2>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6;">
          Hello ${safeName},<br /><br />
          We received a request to reset your password. Use the code below to complete your password reset:
        </p>
        <div style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 16px; background: #f8f5ef; border: 1px solid #d4af37; text-align: center; margin: 20px 0;">
          ${otp}
        </div>
        <p style="font-family: Arial, sans-serif; font-size: 13px; color: #555555;">
          This code expires in <strong>10 minutes</strong>. If you did not request a password reset, please ignore this email.
        </p>
      </div>
    `.trim();

    await sendEmail({ to: toEmail, subject, text, html });
  },

  async sendPasswordChangedNotificationEmail(
    toEmail: string,
    name: string
  ): Promise<void> {
    const safeName = escapeHtml(name);
    const subject = "Your password was changed — Ishani Collection";
    const text = [
      `Hello ${name},`,
      "",
      "Your Ishani Collection admin password was changed.",
      "All active sessions have been signed out. If you did not make this change, please contact support immediately.",
    ].join("\n");

    const html = `
      <div style="font-family: Georgia, serif; color: #141414; max-width: 520px; margin: 0 auto; padding: 24px;">
        <h2 style="margin-bottom: 12px;">Ishani Collection</h2>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6;">
          Hello ${safeName},<br /><br />
          Your Ishani Collection admin password was changed. All active sessions have been signed out.
        </p>
        <p style="font-family: Arial, sans-serif; font-size: 13px; color: #555555;">
          If you did not make this change, please reset your password or contact support immediately.
        </p>
      </div>
    `.trim();

    await sendEmail({ to: toEmail, subject, text, html });
  },

  async sendAccountDeletedEmail(toEmail: string, name: string): Promise<void> {
    const safeName = escapeHtml(name);
    const subject = "Account deleted — Ishani Collection";
    const text = [
      `Hello ${name},`,
      "",
      "Your Ishani Collection account has been deactivated and your personal details have been anonymised as requested.",
      "Past order invoices are retained strictly for tax and regulatory compliance.",
    ].join("\n");

    const html = `
      <div style="font-family: Georgia, serif; color: #141414; max-width: 520px; margin: 0 auto; padding: 24px;">
        <h2 style="margin-bottom: 12px;">Ishani Collection</h2>
        <p style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.6;">
          Hello ${safeName},<br /><br />
          Your Ishani Collection account has been deactivated and your personal details have been anonymised as requested.
        </p>
        <p style="font-family: Arial, sans-serif; font-size: 13px; color: #555555;">
          Past order records remain archived strictly for tax and statutory compliance.
        </p>
      </div>
    `.trim();

    await sendEmail({ to: toEmail, subject, text, html });
  },

  async sendCodOrderConfirmationEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    createdAt: Date;
    items: OrderEmailItem[];
    subtotalPaise: number;
    discountPaise: number;
    shippingPaise: number;
    totalPaise: number;
    shippingCity: string;
    shippingState: string;
    shippingPincode: string;
  }): Promise<void> {
    const clientUrl = getClientUrl();
    const orderUrl = `${clientUrl}/account?tab=orders`;
    const orderDate = params.createdAt.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const subject = `Order Confirmed (${params.orderNumber}) — Cash on Delivery`;

    const text = [
      `Hello ${params.customerName},`,
      "",
      `Thank you for your Cash on Delivery order #${params.orderNumber} placed on ${orderDate}.`,
      "",
      formatOrderItemsText(params.items),
      "",
      `Item Subtotal: ${formatInr(params.subtotalPaise)}`,
      ...(params.discountPaise > 0
        ? [`Discount: -${formatInr(params.discountPaise)}`]
        : []),
      `Shipping: ${params.shippingPaise === 0 ? "Complimentary" : formatInr(params.shippingPaise)}`,
      `Total Payable on Delivery: ${formatInr(params.totalPaise)}`,
      `Delivery Location: ${params.shippingCity}, ${params.shippingState} - ${params.shippingPincode}`,
      "",
      `View your order: ${orderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Order Confirmation · Cash on Delivery",
      heading: `Thank you, ${escapeHtml(params.customerName)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Your Cash on Delivery order <strong>${escapeHtml(params.orderNumber)}</strong> has been placed on ${escapeHtml(orderDate)}.</p>
        ${renderOrderItemsTableHtml(params.items)}
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size: 13px; margin-top: 8px;">
          <tr><td style="padding: 4px 0; color: #57534E;">Item Subtotal</td><td align="right">${formatInr(params.subtotalPaise)}</td></tr>
          ${
            params.discountPaise > 0
              ? `<tr><td style="padding: 4px 0; color: #57534E;">Discount</td><td align="right">-${formatInr(params.discountPaise)}</td></tr>`
              : ""
          }
          <tr><td style="padding: 4px 0; color: #57534E;">Shipping</td><td align="right">${params.shippingPaise === 0 ? "Complimentary" : formatInr(params.shippingPaise)}</td></tr>
          <tr><td style="padding: 8px 0 0; border-top: 1px solid #E7E5E4; font-weight: 600; color: #1C1917;">Total Payable on Delivery</td><td align="right" style="padding: 8px 0 0; border-top: 1px solid #E7E5E4; font-weight: 600; color: #1C1917;">${formatInr(params.totalPaise)}</td></tr>
        </table>
        <p style="margin: 14px 0 0; font-size: 13px; color: #57534E;">
          Destination: ${escapeHtml(params.shippingCity)}, ${escapeHtml(params.shippingState)} &ndash; ${escapeHtml(params.shippingPincode)}
        </p>
      `,
      ctaLabel: "View Order Details",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject,
      text,
      html,
      eventKey: `cod-confirm:${params.orderId}`,
    });
  },

  async sendRazorpayPaymentConfirmationEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    totalPaise: number;
    paymentId: string;
    items: OrderEmailItem[];
  }): Promise<void> {
    const clientUrl = getClientUrl();
    const orderUrl = `${clientUrl}/account?tab=orders`;
    const subject = `Payment Received for Order ${params.orderNumber} — Ishani Collection`;

    const text = [
      `Hello ${params.customerName},`,
      "",
      `We have received your payment of ${formatInr(params.totalPaise)} for order #${params.orderNumber}.`,
      `Payment Reference: ${params.paymentId}`,
      "",
      formatOrderItemsText(params.items),
      "",
      `View your order: ${orderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Payment Confirmed",
      heading: `Payment received for ${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${escapeHtml(params.customerName)}, your payment of <strong>${formatInr(params.totalPaise)}</strong> has been verified.</p>
        <p style="margin: 0 0 12px; font-size: 13px; color: #57534E;">Payment Reference: <strong style="color: #1C1917;">${escapeHtml(params.paymentId)}</strong></p>
        ${renderOrderItemsTableHtml(params.items)}
      `,
      ctaLabel: "View Order Details",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject,
      text,
      html,
      eventKey: `razorpay-confirm:${params.orderId}`,
    });
  },

  async sendOrderStatusUpdateEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    statusLabel: "Order Confirmed" | "Processing" | "Cancelled";
    nextStatus: string;
    historyCount: number;
    note?: string;
  }): Promise<void> {
    const clientUrl = getClientUrl();
    const orderUrl = `${clientUrl}/account?tab=orders`;
    const subject = `Order ${params.orderNumber}: ${params.statusLabel} — Ishani Collection`;

    const text = [
      `Hello ${params.customerName},`,
      "",
      `Your order #${params.orderNumber} status has been updated to: ${params.statusLabel}.`,
      ...(params.note ? [`Note: ${params.note}`] : []),
      "",
      `View your order: ${orderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Order Status Update",
      heading: `${escapeHtml(params.statusLabel)} — ${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Hello ${escapeHtml(params.customerName)}, your order <strong>${escapeHtml(params.orderNumber)}</strong> is now <strong>${escapeHtml(params.statusLabel)}</strong>.</p>
        ${
          params.note
            ? `<p style="margin: 0; font-size: 13px; color: #57534E;">Note: ${escapeHtml(params.note)}</p>`
            : ""
        }
      `,
      ctaLabel: "View Order Details",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject,
      text,
      html,
      eventKey: `order-status:${params.orderId}:${params.nextStatus}:${params.historyCount}`,
    });
  },

  async sendAdminNewOrderEmail(params: {
    orderId: string;
    orderNumber: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    items: OrderEmailItem[];
    totalPaise: number;
    paymentMethod: string;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) {
      return;
    }

    const clientUrl = getClientUrl();
    const adminOrderUrl = `${clientUrl}/admin/orders/${params.orderId}`;
    const paymentLabel =
      params.paymentMethod === "cod" ? "Cash on Delivery (COD)" : `Prepaid (${params.paymentMethod})`;
    const subject = `[Admin] New Order ${params.orderNumber} — ${formatInr(params.totalPaise)}`;

    const text = [
      `New order received: #${params.orderNumber}`,
      `Customer: ${params.customerName} (${params.customerEmail}, ${params.customerPhone})`,
      `Payment Method: ${paymentLabel}`,
      `Order Amount: ${formatInr(params.totalPaise)}`,
      "",
      formatOrderItemsText(params.items),
      "",
      `Open in Admin: ${adminOrderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Admin Order Alert",
      heading: `New Order ${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>Customer:</strong> ${escapeHtml(params.customerName)}</p>
        <p style="margin: 0 0 8px;"><strong>Contact:</strong> ${escapeHtml(params.customerEmail)} &middot; ${escapeHtml(params.customerPhone)}</p>
        <p style="margin: 0 0 12px;"><strong>Payment:</strong> ${escapeHtml(paymentLabel)} &middot; <strong>Total:</strong> ${formatInr(params.totalPaise)}</p>
        ${renderOrderItemsTableHtml(params.items)}
      `,
      ctaLabel: "View Admin Order",
      ctaUrl: adminOrderUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject,
      text,
      html,
      eventKey: `admin-new-order:${params.orderId}`,
    });
  },

  async sendAdminNewCustomerEmail(params: {
    userId: string;
    name: string;
    email: string;
  }): Promise<void> {
    if (!isAdminNewCustomerEmailEnabled()) {
      return;
    }
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) {
      return;
    }

    const clientUrl = getClientUrl();
    const subject = `[Admin] New Customer Registered — ${params.name}`;
    const text = [
      "A new customer has registered on Ishani Collection.",
      `Name: ${params.name}`,
      `Email: ${params.email}`,
      `Customers Directory: ${clientUrl}/admin/customers`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Admin Customer Alert",
      heading: "New Customer Registration",
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>Name:</strong> ${escapeHtml(params.name)}</p>
        <p style="margin: 0;"><strong>Email:</strong> ${escapeHtml(params.email)}</p>
      `,
      ctaLabel: "View Customers",
      ctaUrl: `${clientUrl}/admin/customers`,
    });

    await sendEmail({
      to: adminEmail,
      subject,
      text,
      html,
      eventKey: `admin-new-customer:${params.userId}`,
    });
  },

  async sendAdminLowStockAlertEmail(params: {
    productId: string;
    variantId: string;
    productName: string;
    sku: string;
    colour?: string;
    currentStock: number;
    threshold: number;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) {
      return;
    }

    const clientUrl = getClientUrl();
    const inventoryUrl = `${clientUrl}/admin/inventory`;
    const subject = `[Admin] Low Stock Alert: ${params.productName} (${params.sku})`;
    const text = [
      `Low stock alert for ${params.productName} (${params.sku}${params.colour ? ` - ${params.colour}` : ""}).`,
      `Current Stock: ${params.currentStock}`,
      `Configured Threshold: ${params.threshold}`,
      `Manage Inventory: ${inventoryUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Admin Inventory Alert",
      heading: `Low Stock: ${escapeHtml(params.productName)}`,
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>SKU:</strong> ${escapeHtml(params.sku)}${params.colour ? ` (${escapeHtml(params.colour)})` : ""}</p>
        <p style="margin: 0 0 8px;"><strong>Current Stock:</strong> ${params.currentStock}</p>
        <p style="margin: 0;"><strong>Threshold:</strong> ${params.threshold}</p>
      `,
      ctaLabel: "Open Inventory",
      ctaUrl: inventoryUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject,
      text,
      html,
      eventKey: `low-stock:${params.productId}:${params.variantId}`,
    });
  },

  async sendAdminContactInquiryEmail(params: {
    inquiryId: string;
    name: string;
    email: string;
    subject: string;
    message: string;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) {
      return;
    }

    const clientUrl = getClientUrl();
    const contentUrl = `${clientUrl}/admin/content`;
    const mailSubject = `[Admin] Contact Inquiry: ${params.subject}`;
    const text = [
      "A new contact inquiry was submitted on Ishani Collection.",
      `From: ${params.name} (${params.email})`,
      `Subject: ${params.subject}`,
      `Message: ${params.message}`,
      `Manage Inquiries: ${contentUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Contact Atelier",
      heading: escapeHtml(params.subject),
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>From:</strong> ${escapeHtml(params.name)} (${escapeHtml(params.email)})</p>
        <p style="margin: 0 0 12px; white-space: pre-line;">${escapeHtml(params.message)}</p>
      `,
      ctaLabel: "Open Admin Inquiries",
      ctaUrl: contentUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `contact-inquiry:${params.inquiryId}`,
    });
  },

  async sendContactInquiryAcknowledgementEmail(params: {
    inquiryId: string;
    toEmail: string;
    name: string;
    subject: string;
  }): Promise<void> {
    const clientUrl = getClientUrl();
    const mailSubject = `We received your inquiry: ${params.subject}`;
    const text = [
      `Dear ${params.name},`,
      "",
      `Thank you for contacting Ishani Collection regarding "${params.subject}".`,
      "Our team has received your message and will respond shortly.",
      "",
      `Visit Ishani Collection: ${clientUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Customer Care",
      heading: "We Have Received Your Message",
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(params.name)},</p>
        <p style="margin: 0 0 12px;">Thank you for reaching out regarding <strong>${escapeHtml(params.subject)}</strong>. Our team will get back to you shortly.</p>
      `,
      ctaLabel: "Visit Ishani Collection",
      ctaUrl: clientUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `contact-inquiry-ack:${params.inquiryId}`,
    });
  },

  async sendCustomerPaymentFailedEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    reason: string;
    eventKey: string;
  }): Promise<void> {
    const orderUrl = `${getClientUrl()}/account/orders/${params.orderId}`;
    const mailSubject = `Action required: Payment failed for Order #${params.orderNumber}`;
    const text = [
      `Dear ${params.customerName},`,
      "",
      `Your payment for Order #${params.orderNumber} could not be completed (${params.reason}).`,
      `You can retry payment from your order page: ${orderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Payment Notice",
      heading: `Payment Failed for #${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(params.customerName)},</p>
        <p style="margin: 0 0 12px;">We could not complete your payment (${escapeHtml(params.reason)}). Your order has been saved so you can retry payment anytime.</p>
      `,
      ctaLabel: "Retry Payment",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `customer-payment-failed:${params.orderId}:${params.eventKey}`,
    });
  },

  async sendAdminPaymentFailedEmail(params: {
    orderId: string;
    orderNumber: string;
    customerName: string;
    reason: string;
    eventKey: string;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) return;
    const adminUrl = `${getClientUrl()}/admin/orders/${params.orderId}`;
    const mailSubject = `[Admin] Payment Failed: #${params.orderNumber}`;
    const text = [
      `Payment failed for Order #${params.orderNumber} (${params.customerName}).`,
      `Reason: ${params.reason}`,
      `Review order: ${adminUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Admin Payment Alert",
      heading: `Payment Failed #${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>Customer:</strong> ${escapeHtml(params.customerName)}</p>
        <p style="margin: 0 0 12px;"><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>
      `,
      ctaLabel: "Inspect Order",
      ctaUrl: adminUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `admin-payment-failed:${params.orderId}:${params.eventKey}`,
    });
  },

  async sendCustomerRefundEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    amountPaise: number;
    paymentStatus: string;
    gatewayRefundId: string;
  }): Promise<void> {
    const orderUrl = `${getClientUrl()}/account/orders/${params.orderId}`;
    const amount = formatInr(params.amountPaise);
    const label = params.paymentStatus === "refunded" ? "Full Refund" : "Partial Refund";
    const mailSubject = `${label} processed for Order #${params.orderNumber}`;
    const text = [
      `Dear ${params.customerName},`,
      "",
      `A ${label.toLowerCase()} of ${amount} has been processed for Order #${params.orderNumber}.`,
      `View order details: ${orderUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Refund Confirmation",
      heading: `${label} for #${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(params.customerName)},</p>
        <p style="margin: 0 0 12px;">A ${label.toLowerCase()} of <strong>${escapeHtml(amount)}</strong> has been recorded for your order.</p>
      `,
      ctaLabel: "View Order Details",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `customer-refund:${params.orderId}:${params.gatewayRefundId}`,
    });
  },

  async sendAdminReturnExchangeEmail(params: {
    requestId: string;
    requestType: string;
    orderNumber: string;
    customerName: string;
    reason: string;
    eventSuffix: string;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) return;
    const adminUrl = `${getClientUrl()}/admin/return-exchange`;
    const mailSubject = `[Admin] ${params.requestType} ${params.eventSuffix}: ${params.requestId} (#${params.orderNumber})`;
    const text = [
      `Request ID: ${params.requestId}`,
      `Order: #${params.orderNumber}`,
      `Customer: ${params.customerName}`,
      `Type: ${params.requestType}`,
      `Reason: ${params.reason}`,
      `Manage: ${adminUrl}`,
    ].join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Returns & Exchanges",
      heading: `${escapeHtml(params.requestType)} ${escapeHtml(params.eventSuffix)} (${escapeHtml(params.requestId)})`,
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>Order:</strong> #${escapeHtml(params.orderNumber)}</p>
        <p style="margin: 0 0 8px;"><strong>Customer:</strong> ${escapeHtml(params.customerName)}</p>
        <p style="margin: 0 0 12px;"><strong>Details:</strong> ${escapeHtml(params.reason)}</p>
      `,
      ctaLabel: "Open Returns & Exchanges",
      ctaUrl: adminUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `admin-re:${params.requestId}:${params.eventSuffix}`,
    });
  },

  async sendAdminShipmentExceptionEmail(params: {
    orderId: string;
    orderNumber: string;
    awbCode?: string;
    statusText: string;
    eventKey: string;
  }): Promise<void> {
    const adminEmail = await resolveAdminRecipientEmail();
    if (!adminEmail) return;
    const adminUrl = `${getClientUrl()}/admin/orders/${params.orderId}`;
    const mailSubject = `[Admin] Shipment Alert #${params.orderNumber}: ${params.statusText}`;
    const text = [
      `Order #${params.orderNumber} reported shipment status: ${params.statusText}.`,
      params.awbCode ? `AWB: ${params.awbCode}` : "",
      `Inspect order: ${adminUrl}`,
    ]
      .filter(Boolean)
      .join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Shipment Exception / RTO",
      heading: `Shipment Alert: #${escapeHtml(params.orderNumber)}`,
      bodyHtml: `
        <p style="margin: 0 0 8px;"><strong>Status:</strong> ${escapeHtml(params.statusText)}</p>
        ${params.awbCode ? `<p style="margin: 0 0 8px;"><strong>AWB:</strong> ${escapeHtml(params.awbCode)}</p>` : ""}
      `,
      ctaLabel: "Manage Shipment",
      ctaUrl: adminUrl,
    });

    await sendEmail({
      to: adminEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `admin-ship-alert:${params.orderId}:${params.eventKey}`,
    });
  },

  async sendCustomerTrackingMilestoneEmail(params: {
    orderId: string;
    orderNumber: string;
    toEmail: string;
    customerName: string;
    statusText: string;
    courierName?: string;
    awbCode?: string;
    trackingUrl?: string;
    eventKey: string;
  }): Promise<void> {
    const orderUrl = `${getClientUrl()}/account/orders/${params.orderId}#tracking`;
    const mailSubject = `Shipping update for Order #${params.orderNumber}: ${params.statusText}`;
    const text = [
      `Dear ${params.customerName},`,
      "",
      `Your order #${params.orderNumber} has a shipping update: ${params.statusText}.`,
      params.courierName ? `Courier: ${params.courierName}` : "",
      params.awbCode ? `AWB: ${params.awbCode}` : "",
      `Track your order: ${orderUrl}`,
    ]
      .filter(Boolean)
      .join("\n");

    const html = renderAtelierEmailLayout({
      eyebrow: "Shipment Update",
      heading: `Order #${escapeHtml(params.orderNumber)}: ${escapeHtml(params.statusText)}`,
      bodyHtml: `
        <p style="margin: 0 0 12px;">Dear ${escapeHtml(params.customerName)},</p>
        <p style="margin: 0 0 8px;">Your shipment status is now <strong>${escapeHtml(params.statusText)}</strong>.</p>
        ${params.courierName ? `<p style="margin: 0 0 6px;"><strong>Courier:</strong> ${escapeHtml(params.courierName)}</p>` : ""}
        ${params.awbCode ? `<p style="margin: 0 0 12px;"><strong>AWB:</strong> ${escapeHtml(params.awbCode)}</p>` : ""}
      `,
      ctaLabel: "Track Order",
      ctaUrl: orderUrl,
    });

    await sendEmail({
      to: params.toEmail,
      subject: mailSubject,
      text,
      html,
      eventKey: `customer-track:${params.orderId}:${params.eventKey}`,
    });
  },
};
