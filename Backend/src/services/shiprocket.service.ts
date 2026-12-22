import crypto from "node:crypto";
import mongoose from "mongoose";
import { env } from "../config/env";
import { orderDao } from "../dao/order.dao";
import { userDao } from "../dao/user.dao";
import { Order, type OrderDocument, type OrderStatus } from "../models/order.model";
import { WebhookEvent } from "../models/webhookEvent.model";
import { AppError } from "../types/common";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { mailerService } from "./mailer.service";
import { notificationService } from "./notification.service";
import { isTransitionAllowed } from "./order.service";

export interface ShiprocketAdhocCreateResponse {
  order_id?: number | string;
  shipment_id?: number | string;
  status?: string;
  status_code?: number;
  onboarding_completed_now?: number;
  awb_code?: string;
  courier_company_id?: string | number;
  courier_name?: string;
}

export interface ShiprocketWebhookPayload {
  awb?: string;
  courier_name?: string;
  current_status?: string;
  current_status_id?: number;
  shipment_status?: string;
  shipment_id?: number | string;
  order_id?: string;
  sr_order_id?: number | string;
  etd?: string;
  current_timestamp?: string;
  tracking_url?: string;
  scans?: Array<{
    date?: string;
    activity?: string;
    location?: string;
    status?: string;
  }>;
}

export interface ShiprocketCourierOption {
  courierCompanyId: number;
  courierName: string;
  rate: number;
  etd: string;
  estimatedDeliveryDays: string;
  codAvailable: boolean;
}

export interface ShiprocketServiceabilityResult {
  serviceable: boolean;
  recommendedCourierId: number | null;
  couriers: ShiprocketCourierOption[];
}

export interface ShiprocketPostcodeDetails {
  postcode: string;
  city: string;
  state: string;
  stateCode?: string;
  country: string;
  localities: string[];
}

export type ShiprocketOrderLookupResult =
  | { found: false }
  | {
      found: true;
      shiprocketOrderId: string;
      shipmentId: string;
      awbCode: string;
      courierName: string;
      status: string;
    };

export interface ShiprocketClient {
  authenticate(): Promise<string>;
  getPostcodeDetails?(
    token: string,
    postcode: string
  ): Promise<ShiprocketPostcodeDetails | null>;
  checkServiceability?(
    token: string,
    params: {
      pickupPostcode: string;
      deliveryPostcode: string;
      weightKg?: number;
      cod?: boolean;
    }
  ): Promise<ShiprocketServiceabilityResult>;
  createAdhocOrder(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse>;
  assignAwb?(
    token: string,
    params: { shipmentId: string; courierId?: number }
  ): Promise<{
    awbCode: string;
    courierCompanyId?: string;
    courierName?: string;
    status?: string;
  }>;
  generateLabel?(
    token: string,
    shipmentIds: string[]
  ): Promise<{ labelUrl: string }>;
  generateManifest?(
    token: string,
    shipmentIds: string[]
  ): Promise<{ manifestUrl: string; status?: string }>;
  cancelShipment?(
    token: string,
    params: { awbCode?: string; shiprocketOrderId?: string }
  ): Promise<{ cancelled: boolean; message?: string }>;
  createReturnOrder?(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse>;
  assignReturnAwb?(
    token: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
  createReturnShipment?(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse>;
  trackByAwbOrShipment(
    token: string,
    params: { awbCode?: string; shipmentId?: string }
  ): Promise<{
    currentStatus?: string;
    courierName?: string;
    awbCode?: string;
    trackingUrl?: string;
    scans?: Array<{ status: string; location?: string; activity?: string; at: Date }>;
  }>;
  findOrderByChannelOrderId?(
    token: string,
    orderNumber: string
  ): Promise<ShiprocketOrderLookupResult>;
}

const STALE_CREATING_THRESHOLD_MS = 2 * 60 * 1000;
const DEFAULT_RECONCILE_RECHECK_DELAY_MS = 2_000;
const MAX_LOOKUP_PAGES = 5;
const LOOKUP_PER_PAGE = 20;
let reconcileRecheckDelayMs = DEFAULT_RECONCILE_RECHECK_DELAY_MS;

export const setShiprocketReconcileDelayForTests = (delayMs: number): void => {
  reconcileRecheckDelayMs = Math.max(0, delayMs);
};

let cachedToken: { token: string; expiresAt: number } | null = null;
const inFlightOrderShipments = new Set<string>();
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
const serviceabilityCache = new Map<
  string,
  { result: ShiprocketServiceabilityResult; expiresAt: number }
>();
const SERVICEABILITY_TTL_MS = 10 * 60 * 1000;

export function resetShiprocketTokenCacheForTests(): void {
  cachedToken = null;
}

export function resetShiprocketServiceabilityCacheForTests(): void {
  serviceabilityCache.clear();
}

function parseJwtExpiryMs(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as { exp?: number };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      // Refresh 5 minutes before actual JWT expiry
      return payload.exp * 1000 - 5 * 60 * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12_000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let data: Record<string, unknown> = {};
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
      } catch {
        data = { message: text.slice(0, 300) };
      }
    }
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new AppError(
        504,
        "Shiprocket API request timed out.",
        "SHIPROCKET_TIMEOUT"
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchShiprocketAuthorized(
  url: string,
  token: string,
  init: Omit<RequestInit, "headers"> & { headers?: Record<string, string> }
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const first = await fetchJsonWithTimeout(url, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (first.status !== 401) {
    return first;
  }

  // Token may have been revoked or expired early: clear cache, re-auth once, and retry
  cachedToken = null;
  const freshToken = await defaultShiprocketClient.authenticate();
  return fetchJsonWithTimeout(url, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${freshToken}`,
    },
  });
}

export const defaultShiprocketClient: ShiprocketClient = {
  async authenticate(): Promise<string> {
    if (!env.SHIPROCKET_EMAIL || !env.SHIPROCKET_PASSWORD) {
      throw new AppError(
        503,
        "Shiprocket Lite credentials are not configured on the server.",
        "SHIPROCKET_NOT_CONFIGURED"
      );
    }

    if (cachedToken && Date.now() < cachedToken.expiresAt) {
      return cachedToken.token;
    }

    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchJsonWithTimeout(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: env.SHIPROCKET_EMAIL,
        password: env.SHIPROCKET_PASSWORD,
      }),
    });

    const token = typeof res.data.token === "string" ? res.data.token : "";
    if (!res.ok || !token) {
      throw new AppError(
        502,
        "Failed to authenticate with Shiprocket Lite API.",
        "SHIPROCKET_AUTH_FAILED"
      );
    }

    const jwtExpMs = parseJwtExpiryMs(token);
    // Shiprocket tokens typically last ~10 days; cache safely using JWT exp or 6h fallback
    cachedToken = {
      token,
      expiresAt: jwtExpMs && jwtExpMs > Date.now() ? jwtExpMs : Date.now() + 6 * 60 * 60 * 1000,
    };
    return token;
  },

  async checkServiceability(
    token: string,
    params: {
      pickupPostcode: string;
      deliveryPostcode: string;
      weightKg?: number;
      cod?: boolean;
    }
  ): Promise<ShiprocketServiceabilityResult> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const qs = new URLSearchParams({
      pickup_postcode: params.pickupPostcode,
      delivery_postcode: params.deliveryPostcode,
      weight: String(params.weightKg ?? 0.5),
      cod: params.cod ? "1" : "0",
    });
    const res = await fetchShiprocketAuthorized(
      `${baseUrl}/courier/serviceability/?${qs.toString()}`,
      token,
      { method: "GET" }
    );

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket serviceability API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_SERVICEABILITY_FAILED");
    }

    const dataObj = (res.data.data ?? res.data) as Record<string, unknown>;
    const rawCouriers = Array.isArray(dataObj.available_courier_companies)
      ? (dataObj.available_courier_companies as Array<Record<string, unknown>>)
      : [];

    const couriers: ShiprocketCourierOption[] = rawCouriers.map((c) => ({
      courierCompanyId: Number(c.courier_company_id ?? 0),
      courierName: String(c.courier_name ?? "Courier"),
      rate: Number(c.rate ?? c.freight_charge ?? 0),
      etd: typeof c.etd === "string" ? c.etd : "",
      estimatedDeliveryDays: String(c.estimated_delivery_days ?? ""),
      codAvailable: Number(c.cod ?? 0) === 1,
    }));

    const recommendedId =
      typeof dataObj.recommended_courier_company_id === "number"
        ? dataObj.recommended_courier_company_id
        : couriers[0]?.courierCompanyId ?? null;

    return {
      serviceable: couriers.length > 0,
      recommendedCourierId: recommendedId,
      couriers,
    };
  },

  async getPostcodeDetails(
    token: string,
    postcode: string
  ): Promise<ShiprocketPostcodeDetails | null> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchShiprocketAuthorized(
      `${baseUrl}/open/postcode/details?postcode=${encodeURIComponent(postcode)}`,
      token,
      { method: "GET" }
    );

    if (res.status === 404 || res.status === 422) {
      return null;
    }

    if (!res.ok) {
      throw new AppError(
        502,
        "Shiprocket postcode lookup failed.",
        "SHIPROCKET_POSTCODE_FAILED"
      );
    }

    if (res.data.success === false) {
      return null;
    }

    const details = (res.data.postcode_details ?? {}) as Record<string, unknown>;
    const city = typeof details.city === "string" ? details.city.trim() : "";
    const state = typeof details.state === "string" ? details.state.trim() : "";
    if (!city && !state) {
      return null;
    }

    const rawLocalities = Array.isArray(details.locality) ? details.locality : [];
    const localities = rawLocalities
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);

    return {
      postcode: typeof details.postcode === "string" ? details.postcode.trim() : postcode,
      city,
      state,
      stateCode:
        typeof details.state_code === "string" ? details.state_code.trim() : undefined,
      country:
        typeof details.country === "string" && details.country.trim()
          ? details.country.trim()
          : "India",
      localities,
    };
  },

  async createAdhocOrder(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchShiprocketAuthorized(`${baseUrl}/orders/create/adhoc`, token, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_CREATE_FAILED");
    }

    return res.data as unknown as ShiprocketAdhocCreateResponse;
  },

  async assignAwb(
    token: string,
    params: { shipmentId: string; courierId?: number }
  ) {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const body: Record<string, unknown> = {
      shipment_id: Number(params.shipmentId) || params.shipmentId,
    };
    if (params.courierId) {
      body.courier_id = params.courierId;
    }

    const res = await fetchShiprocketAuthorized(`${baseUrl}/courier/assign/awb`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket AWB API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_AWB_FAILED");
    }

    const responseObj = (res.data.response ?? {}) as Record<string, unknown>;
    const nestedData = (responseObj.data ?? res.data) as Record<string, unknown>;
    const awbCode = String(nestedData.awb_code ?? res.data.awb_code ?? "");
    if (!awbCode) {
      throw new AppError(
        502,
        "Shiprocket did not return an AWB code.",
        "SHIPROCKET_AWB_MISSING"
      );
    }

    return {
      awbCode,
      courierCompanyId: nestedData.courier_company_id
        ? String(nestedData.courier_company_id)
        : undefined,
      courierName:
        typeof nestedData.courier_name === "string"
          ? nestedData.courier_name
          : typeof res.data.courier_name === "string"
          ? res.data.courier_name
          : undefined,
      status: "AWB_ASSIGNED",
    };
  },

  async generateLabel(token: string, shipmentIds: string[]) {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const ids = shipmentIds.map((id) => Number(id) || id);
    const res = await fetchShiprocketAuthorized(
      `${baseUrl}/courier/generate/label`,
      token,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shipment_id: ids }),
      }
    );

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket label API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_LABEL_FAILED");
    }

    const labelUrl =
      typeof res.data.label_url === "string" ? res.data.label_url : "";
    if (!labelUrl) {
      throw new AppError(
        502,
        "Shiprocket did not return a shipping label URL.",
        "SHIPROCKET_LABEL_MISSING"
      );
    }

    return { labelUrl };
  },

  async generateManifest(token: string, shipmentIds: string[]) {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const ids = shipmentIds.map((id) => Number(id) || id);
    const res = await fetchShiprocketAuthorized(
      `${baseUrl}/manifests/generate`,
      token,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shipment_id: ids }),
      }
    );

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket manifest API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_MANIFEST_FAILED");
    }

    return {
      manifestUrl:
        typeof res.data.manifest_url === "string" ? res.data.manifest_url : "",
      status:
        typeof res.data.status === "number" || typeof res.data.status === "string"
          ? String(res.data.status)
          : "GENERATED",
    };
  },

  async cancelShipment(
    token: string,
    params: { awbCode?: string; shiprocketOrderId?: string }
  ) {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    if (params.awbCode) {
      const res = await fetchShiprocketAuthorized(
        `${baseUrl}/orders/cancel/shipment/awbs`,
        token,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ awbs: [params.awbCode] }),
        }
      );

      if (!res.ok) {
        const msg =
          typeof res.data.message === "string" && res.data.message.trim()
            ? res.data.message.trim()
            : `Shiprocket cancel shipment API returned status ${res.status}`;
        throw new AppError(502, msg, "SHIPROCKET_CANCEL_FAILED");
      }

      return {
        cancelled: true,
        message:
          typeof res.data.message === "string"
            ? res.data.message
            : "Shipment cancellation requested.",
      };
    }

    if (params.shiprocketOrderId) {
      const res = await fetchShiprocketAuthorized(`${baseUrl}/orders/cancel`, token, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: [Number(params.shiprocketOrderId) || params.shiprocketOrderId],
        }),
      });

      if (!res.ok) {
        const msg =
          typeof res.data.message === "string" && res.data.message.trim()
            ? res.data.message.trim()
            : `Shiprocket cancel order API returned status ${res.status}`;
        throw new AppError(502, msg, "SHIPROCKET_CANCEL_FAILED");
      }

      return {
        cancelled: true,
        message:
          typeof res.data.message === "string"
            ? res.data.message
            : "Shiprocket order cancelled.",
      };
    }

    throw new AppError(
      400,
      "No AWB code or Shiprocket order ID available for cancellation.",
      "SHIPMENT_NOT_FOUND"
    );
  },

  async createReturnOrder(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchShiprocketAuthorized(`${baseUrl}/orders/create/return`, token, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket return order API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_RETURN_CREATE_FAILED");
    }

    return res.data as unknown as ShiprocketAdhocCreateResponse;
  },

  async assignReturnAwb(
    token: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchShiprocketAuthorized(`${baseUrl}/courier/assign/awb`, token, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ...payload, is_return: 1 }),
    });

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket return AWB API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_RETURN_AWB_FAILED");
    }

    return res.data;
  },

  async createReturnShipment(
    token: string,
    payload: Record<string, unknown>
  ): Promise<ShiprocketAdhocCreateResponse> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const res = await fetchShiprocketAuthorized(
      `${baseUrl}/shipments/create/return-shipment`,
      token,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket combined return shipment API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_RETURN_SHIPMENT_FAILED");
    }

    return res.data as unknown as ShiprocketAdhocCreateResponse;
  },

  async findOrderByChannelOrderId(
    token: string,
    orderNumber: string
  ): Promise<ShiprocketOrderLookupResult> {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const normalizedTarget = orderNumber.trim();

    for (let page = 1; page <= MAX_LOOKUP_PAGES; page += 1) {
      const res = await fetchShiprocketAuthorized(
        `${baseUrl}/orders?search=${encodeURIComponent(orderNumber)}&page=${page}&per_page=${LOOKUP_PER_PAGE}`,
        token,
        { method: "GET" }
      );

      if (!res.ok) {
        const msg =
          typeof res.data.message === "string" && res.data.message.trim()
            ? res.data.message.trim()
            : `Shiprocket order lookup API returned status ${res.status}`;
        throw new AppError(502, msg, "SHIPROCKET_RECONCILIATION_INCONCLUSIVE");
      }

      const rows = Array.isArray(res.data.data) ? res.data.data : null;
      if (!rows) {
        throw new AppError(
          502,
          "Unexpected Shiprocket order lookup response.",
          "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
        );
      }

      const matched = rows.find((entry) => {
        if (!entry || typeof entry !== "object") return false;
        const channelId = String(
          (entry as Record<string, unknown>).channel_order_id ?? ""
        ).trim();
        return channelId === normalizedTarget;
      }) as Record<string, unknown> | undefined;

      if (matched) {
        const shipments = Array.isArray(matched.shipments)
          ? (matched.shipments as Array<Record<string, unknown>>)
          : [];
        const primaryShipment = shipments[0] ?? {};

        return {
          found: true,
          shiprocketOrderId: String(matched.id ?? matched.order_id ?? "").trim(),
          shipmentId: String(primaryShipment.id ?? matched.shipment_id ?? "").trim(),
          awbCode: String(primaryShipment.awb ?? matched.awb_code ?? "").trim(),
          courierName: String(
            primaryShipment.courier ?? matched.courier_name ?? ""
          ).trim(),
          status: String(
            primaryShipment.status ?? matched.status ?? "NEW"
          ).trim() || "NEW",
        };
      }

      const meta = res.data.meta as Record<string, unknown> | undefined;
      if (meta !== undefined) {
        if (
          typeof meta !== "object" ||
          meta === null ||
          typeof meta.pagination !== "object" ||
          meta.pagination === null
        ) {
          throw new AppError(
            502,
            "Malformed Shiprocket pagination metadata.",
            "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
          );
        }
        const pag = meta.pagination as Record<string, unknown>;
        const currentPage = Number(pag.current_page ?? page);
        const totalPages = Number(pag.total_pages);
        if (
          !Number.isFinite(currentPage) ||
          !Number.isFinite(totalPages) ||
          currentPage < 1 ||
          totalPages < 1
        ) {
          throw new AppError(
            502,
            "Invalid Shiprocket pagination metadata.",
            "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
          );
        }
        if (currentPage < totalPages) {
          if (page >= MAX_LOOKUP_PAGES) {
            throw new AppError(
              502,
              "Shiprocket order lookup exceeded pagination limit; result inconclusive.",
              "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
            );
          }
          continue;
        }
        return { found: false };
      }

      if (rows.length >= LOOKUP_PER_PAGE) {
        throw new AppError(
          502,
          "Shiprocket order lookup returned unpaginated full page; result inconclusive.",
          "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
        );
      }

      return { found: false };
    }

    throw new AppError(
      502,
      "Shiprocket order lookup exceeded pagination limit; result inconclusive.",
      "SHIPROCKET_RECONCILIATION_INCONCLUSIVE"
    );
  },

  async trackByAwbOrShipment(
    token: string,
    params: { awbCode?: string; shipmentId?: string }
  ) {
    const baseUrl = env.SHIPROCKET_API_BASE_URL.replace(/\/+$/, "");
    const endpoint = params.awbCode
      ? `${baseUrl}/courier/track/awb/${encodeURIComponent(params.awbCode)}`
      : `${baseUrl}/courier/track/shipment/${encodeURIComponent(params.shipmentId ?? "")}`;

    const res = await fetchShiprocketAuthorized(endpoint, token, {
      method: "GET",
    });

    if (!res.ok) {
      const msg =
        typeof res.data.message === "string" && res.data.message.trim()
          ? res.data.message.trim()
          : `Shiprocket tracking API returned status ${res.status}`;
      throw new AppError(502, msg, "SHIPROCKET_TRACK_FAILED");
    }

    const trackingData = (res.data.tracking_data ?? res.data) as Record<string, unknown>;
    const shipmentTrack = Array.isArray(trackingData.shipment_track)
      ? (trackingData.shipment_track[0] as Record<string, unknown> | undefined)
      : undefined;
    const activities = Array.isArray(trackingData.shipment_track_activities)
      ? (trackingData.shipment_track_activities as Array<Record<string, unknown>>)
      : [];

    return {
      currentStatus:
        (typeof shipmentTrack?.current_status === "string"
          ? shipmentTrack.current_status
          : undefined) ||
        (typeof trackingData.track_status === "string"
          ? trackingData.track_status
          : undefined),
      courierName:
        typeof shipmentTrack?.courier_name === "string"
          ? shipmentTrack.courier_name
          : undefined,
      awbCode:
        typeof shipmentTrack?.awb_code === "string"
          ? shipmentTrack.awb_code
          : params.awbCode,
      trackingUrl:
        typeof trackingData.track_url === "string" ? trackingData.track_url : undefined,
      scans: activities.slice(0, 25).map((act) => ({
        status: String(act["sr-status-label"] ?? act.status ?? "Update"),
        location: typeof act.location === "string" ? act.location : "",
        activity: typeof act.activity === "string" ? act.activity : "",
        at: act.date ? new Date(String(act.date)) : new Date(),
      })),
    };
  },
};

function mapShiprocketStatusToOrderStatus(rawStatus: string): OrderStatus | null {
  const normalized = rawStatus.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized.includes("delivered") && !normalized.includes("undelivered") && !normalized.includes("rto")) {
    return "delivered";
  }
  if (
    normalized.includes("shipped") ||
    normalized.includes("in transit") ||
    normalized.includes("out for delivery") ||
    normalized.includes("picked up") ||
    normalized.includes("dispatched")
  ) {
    return "shipped";
  }
  return null;
}

function buildShiprocketOrderPayload(order: OrderDocument, customerEmail: string) {
  const created = order.createdAt ? new Date(order.createdAt) : new Date();
  const orderDate = `${created.getUTCFullYear()}-${String(
    created.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(created.getUTCDate()).padStart(2, "0")} ${String(
    created.getUTCHours()
  ).padStart(2, "0")}:${String(created.getUTCMinutes()).padStart(2, "0")}`;

  const nameParts = order.shippingAddress.fullName.trim().split(/\s+/);
  const firstName = nameParts[0] || "Customer";
  const lastName = nameParts.slice(1).join(" ") || ".";

  return {
    order_id: order.orderNumber,
    order_date: orderDate,
    pickup_location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
    billing_customer_name: firstName,
    billing_last_name: lastName,
    billing_address: order.shippingAddress.line1,
    billing_address_2: order.shippingAddress.line2 || "",
    billing_city: order.shippingAddress.city,
    billing_pincode: order.shippingAddress.pincode,
    billing_state: order.shippingAddress.state,
    billing_country: order.shippingAddress.country || "India",
    billing_email: customerEmail || "orders@ishanicollection.com",
    billing_phone: order.shippingAddress.phone,
    shipping_is_billing: true,
    order_items: order.items.map((item, idx) => ({
      name: `${item.name} (${item.colour})`,
      sku: `${item.productId.toString().slice(-6)}-${idx + 1}`,
      units: Math.max(1, Math.ceil(item.quantity)),
      selling_price: Math.round(item.linePaise / 100 / Math.max(1, Math.ceil(item.quantity))),
    })),
    payment_method: order.payment.method === "cod" ? "COD" : "Prepaid",
    shipping_charges: Math.round(order.shippingPaise / 100),
    total_discount: Math.round(order.discountPaise / 100),
    sub_total: Math.round(Math.max(0, order.subtotalPaise - order.discountPaise) / 100),
    length: 30,
    breadth: 24,
    height: 6,
    weight: 0.5,
  };
}

export const shiprocketService = {
  isConfigured(): boolean {
    return Boolean(env.SHIPROCKET_EMAIL && env.SHIPROCKET_PASSWORD);
  },

  async createShipmentForOrder(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }

    if (order.status === "cancelled" || order.status === "returned") {
      throw new AppError(
        400,
        `Cannot create Shiprocket shipment for a ${order.status} order`,
        "SHIPMENT_NOT_ALLOWED"
      );
    }

    if (order.payment.status === "failed" || order.payment.status === "cancelled") {
      throw new AppError(
        400,
        `Cannot create Shiprocket shipment when payment status is ${order.payment.status}.`,
        "PAYMENT_NOT_ELIGIBLE"
      );
    }

    if (order.payment.method !== "cod" && order.payment.status !== "paid") {
      throw new AppError(
        400,
        "Prepaid order payment must be verified before creating a Shiprocket shipment.",
        "PAYMENT_REQUIRED_FOR_SHIPMENT"
      );
    }

    // Idempotency: return existing shipment if already created
    if (order.shipment?.shipmentId || order.shipment?.shiprocketOrderId) {
      return {
        order: await orderDao.findById(orderId),
        created: false,
      };
    }

    if (order.shipment?.status === "PENDING_RECONCILIATION" || order.shipment?.status === "RECONCILING") {
      throw new AppError(
        409,
        "Previous Shiprocket shipment request is pending reconciliation. Reconcile shipment status before retrying.",
        "SHIPMENT_PENDING_RECONCILIATION"
      );
    }

    if (
      order.shipment?.status === "CREATING" &&
      Date.now() - new Date(order.updatedAt).getTime() >= STALE_CREATING_THRESHOLD_MS
    ) {
      throw new AppError(
        409,
        "Previous Shiprocket shipment creation appears stale. Reconcile shipment status before retrying.",
        "SHIPMENT_PENDING_RECONCILIATION"
      );
    }

    if (inFlightOrderShipments.has(orderId)) {
      throw new AppError(
        409,
        "Shipment creation is already in progress for this order.",
        "SHIPMENT_CREATION_IN_PROGRESS"
      );
    }
    inFlightOrderShipments.add(orderId);

    const previousShipmentStatus = order.shipment?.status ?? "";
    const lockAcquired = await Order.findOneAndUpdate(
      {
        _id: order._id,
        $and: [
          { $or: [{ "shipment.shipmentId": "" }, { "shipment.shipmentId": null }, { "shipment.shipmentId": { $exists: false } }] },
          { $or: [{ "shipment.shiprocketOrderId": "" }, { "shipment.shiprocketOrderId": null }, { "shipment.shiprocketOrderId": { $exists: false } }] },
        ],
        "shipment.status": { $nin: ["CREATING", "PENDING_RECONCILIATION", "RECONCILING"] },
      },
      { $set: { "shipment.status": "CREATING" } },
      { returnDocument: "after" }
    ).exec();

    if (!lockAcquired) {
      inFlightOrderShipments.delete(orderId);
      const latest = await Order.findById(order._id).exec();
      if (latest?.shipment?.shipmentId || latest?.shipment?.shiprocketOrderId) {
        return {
          order: await orderDao.findById(orderId),
          created: false,
        };
      }
      throw new AppError(
        409,
        "Shipment creation is already in progress for this order.",
        "SHIPMENT_CREATION_IN_PROGRESS"
      );
    }

    const user = await userDao.findById(order.userId.toString(), true);
    const payload = buildShiprocketOrderPayload(order, user?.email ?? "");

    try {
      const token = await client.authenticate();
      const response = await client.createAdhocOrder(token, payload);

      const shiprocketOrderId = response.order_id ? String(response.order_id) : "";
      const shipmentId = response.shipment_id ? String(response.shipment_id) : "";
      const awbCode = response.awb_code ? String(response.awb_code) : "";
      const courierName = response.courier_name ? String(response.courier_name) : "";
      const status = response.status ? String(response.status) : "NEW";
      const trackingUrl = awbCode ? `https://shiprocket.co/tracking/${awbCode}` : "";
      const now = new Date();

      const updated = await Order.findByIdAndUpdate(
        order._id,
        {
          $set: {
            shippingProvider: "Shiprocket Lite",
            "shipment.provider": "Shiprocket Lite",
            "shipment.shiprocketOrderId": shiprocketOrderId,
            "shipment.shipmentId": shipmentId,
            "shipment.awbCode": awbCode,
            "shipment.courierName": courierName,
            "shipment.status": status,
            "shipment.trackingUrl": trackingUrl,
            "shipment.bookedAt": now,
            "shipment.lastSyncedAt": now,
            "shipment.lastError": "",
            ...(awbCode
              ? {
                  "tracking.courier": courierName || "Shiprocket Lite",
                  "tracking.trackingNumber": awbCode,
                  "tracking.trackingUrl": trackingUrl,
                }
              : {}),
          },
          $push: {
            "shipment.shipmentStatusHistory": {
              status,
              activity: "Shiprocket Lite order created",
              location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
              at: now,
            },
          },
        },
        { new: true }
      ).exec();

      await auditLogService.record({
        adminId: ctx.adminId,
        action: "ORDER_SHIPROCKET_CREATE",
        entityType: "order",
        entityId: orderId,
        before: { shipmentId: "" },
        after: {
          shiprocketOrderId,
          shipmentId,
          awbCode,
          courierName,
          status,
        },
        ip: ctx.ip,
      });

      void notificationService.notifyShipmentMilestone({
        orderId,
        orderNumber: order.orderNumber,
        userId: order.userId.toString(),
        milestoneKey: `created:${shipmentId || shiprocketOrderId}`,
        title: "Shipment Created",
        message: `Shipment created for order #${order.orderNumber}${awbCode ? ` (AWB: ${awbCode})` : ""}.`,
      });

      return {
        order: updated ? await orderDao.findById(orderId) : null,
        created: true,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket error";
      const isTimeout =
        error instanceof AppError && error.code === "SHIPROCKET_TIMEOUT";
      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "shipment.lastError": safeMsg,
            "shipment.status": isTimeout
              ? "PENDING_RECONCILIATION"
              : previousShipmentStatus,
          },
        }
      ).exec();
      throw error;
    } finally {
      inFlightOrderShipments.delete(orderId);
    }
  },

  async reconcileOrderShipment(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ): Promise<{
    order: Awaited<ReturnType<typeof orderDao.findById>>;
    outcome:
      | "already_linked"
      | "reconciled_existing"
      | "not_found_reset";
    canRetryCreate: boolean;
  }> {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }

    if (order.shipment?.shipmentId || order.shipment?.shiprocketOrderId) {
      return {
        order: await orderDao.findById(orderId),
        outcome: "already_linked",
        canRetryCreate: false,
      };
    }

    const currentStatus = order.shipment?.status ?? "";
    const staleCutoff = new Date(Date.now() - STALE_CREATING_THRESHOLD_MS);
    const isStaleReconciling =
      currentStatus === "RECONCILING" &&
      new Date(order.updatedAt).getTime() <= staleCutoff.getTime();
    if (currentStatus === "RECONCILING" && !isStaleReconciling) {
      throw new AppError(
        409,
        "Shipment reconciliation is already in progress for this order.",
        "SHIPMENT_RECONCILIATION_IN_PROGRESS"
      );
    }

    const isStaleCreating =
      currentStatus === "CREATING" &&
      new Date(order.updatedAt).getTime() <= staleCutoff.getTime();

    if (currentStatus === "CREATING" && !isStaleCreating) {
      throw new AppError(
        409,
        "Shipment creation is currently in progress for this order.",
        "SHIPMENT_CREATION_IN_PROGRESS"
      );
    }

    if (
      currentStatus !== "PENDING_RECONCILIATION" &&
      !isStaleCreating &&
      !isStaleReconciling
    ) {
      throw new AppError(
        409,
        "Order shipment is not pending reconciliation.",
        "SHIPMENT_NOT_PENDING_RECONCILIATION"
      );
    }

    const lockAcquired = await Order.findOneAndUpdate(
      {
        _id: order._id,
        $and: [
          { $or: [{ "shipment.shipmentId": "" }, { "shipment.shipmentId": null }, { "shipment.shipmentId": { $exists: false } }] },
          { $or: [{ "shipment.shiprocketOrderId": "" }, { "shipment.shiprocketOrderId": null }, { "shipment.shiprocketOrderId": { $exists: false } }] },
        ],
        $or: [
          { "shipment.status": "PENDING_RECONCILIATION" },
          { "shipment.status": "CREATING", updatedAt: { $lte: staleCutoff } },
          { "shipment.status": "RECONCILING", updatedAt: { $lte: staleCutoff } },
        ],
      },
      { $set: { "shipment.status": "RECONCILING" } },
      { returnDocument: "after" }
    ).exec();

    if (!lockAcquired) {
      const latest = await Order.findById(order._id).exec();
      if (latest?.shipment?.shipmentId || latest?.shipment?.shiprocketOrderId) {
        return {
          order: await orderDao.findById(orderId),
          outcome: "already_linked",
          canRetryCreate: false,
        };
      }
      throw new AppError(
        409,
        "Shipment reconciliation is already in progress for this order.",
        "SHIPMENT_RECONCILIATION_IN_PROGRESS"
      );
    }

    if (!client.findOrderByChannelOrderId) {
      await Order.updateOne(
        { _id: order._id, "shipment.status": "RECONCILING" },
        { $set: { "shipment.status": "PENDING_RECONCILIATION" } }
      ).exec();
      throw new AppError(
        501,
        "Shiprocket order lookup is not supported by the configured client.",
        "SHIPROCKET_RECONCILIATION_UNSUPPORTED"
      );
    }

    const recordReconciliationAuditSafely = async (input: {
      after: Record<string, unknown>;
    }): Promise<void> => {
      try {
        await auditLogService.record({
          adminId: ctx.adminId,
          action: "ORDER_SHIPROCKET_RECONCILE",
          entityType: "order",
          entityId: orderId,
          before: { shipmentStatus: currentStatus },
          after: input.after,
          ip: ctx.ip,
        });
      } catch (auditError) {
        console.error("[Shiprocket] Reconciliation audit log failed:", {
          orderId,
          outcome: input.after.outcome,
          error: auditError instanceof Error ? auditError.message : String(auditError),
        });
      }
    };

    const now = new Date();
    let committedOutcome: "reconciled_existing" | "not_found_reset" | null = null;
    try {
      const token = await client.authenticate();
      let lookup = await client.findOrderByChannelOrderId(token, order.orderNumber);

      if (!lookup.found) {
        if (reconcileRecheckDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, reconcileRecheckDelayMs));
        }
        lookup = await client.findOrderByChannelOrderId(token, order.orderNumber);
      }

      if (lookup.found) {
        const trackingUrl = lookup.awbCode
          ? `https://shiprocket.co/tracking/${lookup.awbCode}`
          : "";
        await Order.updateOne(
          { _id: order._id, "shipment.status": "RECONCILING" },
          {
            $set: {
              shippingProvider: "Shiprocket Lite",
              "shipment.provider": "Shiprocket Lite",
              "shipment.shiprocketOrderId": lookup.shiprocketOrderId,
              "shipment.shipmentId": lookup.shipmentId,
              "shipment.awbCode": lookup.awbCode,
              "shipment.courierName": lookup.courierName,
              "shipment.status": lookup.status,
              "shipment.trackingUrl": trackingUrl,
              "shipment.bookedAt": order.shipment?.bookedAt ?? now,
              "shipment.lastSyncedAt": now,
              "shipment.lastError": "",
              ...(lookup.awbCode
                ? {
                    "tracking.courier": lookup.courierName || "Shiprocket Lite",
                    "tracking.trackingNumber": lookup.awbCode,
                    "tracking.trackingUrl": trackingUrl,
                  }
                : {}),
            },
            $push: {
              "shipment.shipmentStatusHistory": {
                status: lookup.status,
                activity: "Reconciled existing Shiprocket order after timeout/stale state",
                location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
                at: now,
              },
            },
          }
        ).exec();
        committedOutcome = "reconciled_existing";

        await recordReconciliationAuditSafely({
          after: {
            outcome: "reconciled_existing",
            shiprocketOrderId: lookup.shiprocketOrderId,
            shipmentId: lookup.shipmentId,
            awbCode: lookup.awbCode,
            status: lookup.status,
            reconciledAt: now.toISOString(),
          },
        });

        return {
          order: await orderDao.findById(orderId),
          outcome: "reconciled_existing",
          canRetryCreate: false,
        };
      }

      // Definitively not found across repeated lookup -> safe to reset for retry
      await Order.updateOne(
        { _id: order._id, "shipment.status": "RECONCILING" },
        {
          $set: {
            "shipment.status": "",
            "shipment.lastError": "",
            "shipment.lastSyncedAt": now,
          },
          $push: {
            "shipment.shipmentStatusHistory": {
              status: "RECONCILED_NOT_FOUND",
              activity: "Shiprocket lookup confirmed no remote order exists; safe to retry",
              location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
              at: now,
            },
          },
        }
      ).exec();
      committedOutcome = "not_found_reset";

      await recordReconciliationAuditSafely({
        after: {
          outcome: "not_found_reset",
          shipmentStatus: "",
          reconciledAt: now.toISOString(),
        },
      });

      return {
        order: await orderDao.findById(orderId),
        outcome: "not_found_reset",
        canRetryCreate: true,
      };
    } catch (error) {
      if (committedOutcome) {
        throw error;
      }
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket reconciliation failed";
      await Order.updateOne(
        { _id: order._id, "shipment.status": "RECONCILING" },
        {
          $set: {
            "shipment.status": "PENDING_RECONCILIATION",
            "shipment.lastError": safeMsg,
            "shipment.lastSyncedAt": now,
          },
        }
      ).exec();

      await recordReconciliationAuditSafely({
        after: {
          outcome: "inconclusive",
          shipmentStatus: "PENDING_RECONCILIATION",
          error: safeMsg,
          reconciledAt: now.toISOString(),
        },
      });

      throw error;
    }
  },

  async syncOrderTracking(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }

    const awbCode = order.shipment?.awbCode || order.tracking?.trackingNumber || "";
    const shipmentId = order.shipment?.shipmentId || "";

    if (!awbCode && !shipmentId) {
      throw new AppError(
        400,
        "No Shiprocket shipment ID or AWB code found for this order.",
        "SHIPMENT_NOT_FOUND"
      );
    }

    try {
      const token = await client.authenticate();
      const tracked = await client.trackByAwbOrShipment(token, {
        awbCode: awbCode || undefined,
        shipmentId: shipmentId || undefined,
      });

      const now = new Date();
      const nextAwb = tracked.awbCode || awbCode;
      const nextCourier =
        tracked.courierName || order.shipment?.courierName || "Shiprocket Lite";
      const nextTrackingUrl =
        tracked.trackingUrl ||
        order.shipment?.trackingUrl ||
        (nextAwb ? `https://shiprocket.co/tracking/${nextAwb}` : "");
      const nextShipmentStatus =
        tracked.currentStatus || order.shipment?.status || "SYNCED";

      const updateOps: Record<string, unknown> = {
        $set: {
          "shipment.status": nextShipmentStatus,
          "shipment.courierName": nextCourier,
          "shipment.awbCode": nextAwb,
          "shipment.trackingUrl": nextTrackingUrl,
          "shipment.lastSyncedAt": now,
          "shipment.lastError": "",
          ...(nextAwb
            ? {
                "tracking.courier": nextCourier,
                "tracking.trackingNumber": nextAwb,
                "tracking.trackingUrl": nextTrackingUrl,
              }
            : {}),
        },
      };

      if (tracked.scans && tracked.scans.length > 0) {
        (updateOps.$set as Record<string, unknown>)["shipment.shipmentStatusHistory"] =
          tracked.scans;
      }

      const mappedOrderStatus = mapShiprocketStatusToOrderStatus(nextShipmentStatus);
      const isStaleOrCancelled =
        (order.status === "delivered" && mappedOrderStatus === "shipped") ||
        nextShipmentStatus.toUpperCase().includes("CANCEL") ||
        order.shipment?.status === "CANCELLED";
      if (
        !isStaleOrCancelled &&
        mappedOrderStatus &&
        mappedOrderStatus !== order.status &&
        isTransitionAllowed(order.status, mappedOrderStatus, order.payment.method)
      ) {
        (updateOps.$set as Record<string, unknown>).status = mappedOrderStatus;
        updateOps.$push = {
          statusHistory: {
            status: mappedOrderStatus,
            note: `Synced from Shiprocket Lite (${nextShipmentStatus})`,
            adminId: new mongoose.Types.ObjectId(ctx.adminId),
            at: now,
          },
        };
      }

      await Order.updateOne({ _id: order._id }, updateOps).exec();
      return {
        order: await orderDao.findById(orderId),
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket sync error";
      await Order.updateOne(
        { _id: order._id },
        { $set: { "shipment.lastError": safeMsg } }
      ).exec();
      throw error;
    }
  },

  verifyWebhookToken(providedToken: string): boolean {
    const expected = env.SHIPROCKET_WEBHOOK_TOKEN;
    if (!expected) {
      throw new AppError(
        503,
        "Shiprocket webhook token is not configured on the server.",
        "SHIPROCKET_WEBHOOK_UNCONFIGURED"
      );
    }
    const providedBuf = Buffer.from(providedToken || "");
    const expectedBuf = Buffer.from(expected);
    if (providedBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  },

  async handleWebhook(providedToken: string, payload: ShiprocketWebhookPayload) {
    if (!this.verifyWebhookToken(providedToken)) {
      throw new AppError(401, "Invalid Shiprocket webhook token.", "INVALID_WEBHOOK_TOKEN");
    }

    const awb = typeof payload.awb === "string" ? payload.awb.trim() : "";
    const shipmentId =
      payload.shipment_id !== undefined ? String(payload.shipment_id).trim() : "";
    const srOrderId =
      payload.sr_order_id !== undefined ? String(payload.sr_order_id).trim() : "";
    const orderNumber =
      typeof payload.order_id === "string" ? payload.order_id.trim() : "";

    const orClauses: Array<Record<string, unknown>> = [];
    if (awb) orClauses.push({ "shipment.awbCode": awb });
    if (shipmentId) orClauses.push({ "shipment.shipmentId": shipmentId });
    if (srOrderId) orClauses.push({ "shipment.shiprocketOrderId": srOrderId });
    if (orderNumber) orClauses.push({ orderNumber });

    if (orClauses.length === 0) {
      return { matched: false, updated: false };
    }

    const order = await Order.findOne({ $or: orClauses }).exec();
    if (!order) {
      return { matched: false, updated: false };
    }

    const statusText = (
      payload.current_status ||
      payload.shipment_status ||
      ""
    ).trim();
    const courierName =
      typeof payload.courier_name === "string" && payload.courier_name.trim()
        ? payload.courier_name.trim()
        : order.shipment?.courierName || "Shiprocket Lite";
    const nextAwb = awb || order.shipment?.awbCode || "";
    const nextTrackingUrl =
      (typeof payload.tracking_url === "string" && payload.tracking_url.trim()) ||
      order.shipment?.trackingUrl ||
      (nextAwb ? `https://shiprocket.co/tracking/${nextAwb}` : "");
    const now = new Date();

    const existingHistory = order.shipment?.shipmentStatusHistory ?? [];
    const lastEntry = existingHistory[existingHistory.length - 1];
    const isDuplicateStatus =
      Boolean(statusText) &&
      lastEntry &&
      lastEntry.status === statusText &&
      existingHistory.length > 0;
    const etd = typeof payload.etd === "string" && payload.etd.trim() ? payload.etd.trim() : "";
    const currentTimestamp =
      typeof payload.current_timestamp === "string" ? payload.current_timestamp.trim() : "";
    const scansKey = Array.isArray(payload.scans) ? JSON.stringify(payload.scans) : "";
    const srEventId = `sr:${crypto
      .createHash("sha256")
      .update(
        `${order._id.toString()}|${shipmentId}|${nextAwb}|${statusText}|${etd}|${currentTimestamp}|${scansKey}`
      )
      .digest("hex")}`;

    try {
      await WebhookEvent.create({
        eventId: srEventId,
        event: statusText ? `shiprocket:${statusText}` : "shiprocket:update",
        entityId: shipmentId || nextAwb || order._id.toString(),
        processedAt: now,
      });
    } catch (error) {
      const isDup =
        typeof error === "object" &&
        error !== null &&
        (error as { code?: number }).code === 11000;
      if (isDup) {
        return {
          matched: true,
          updated: false,
          duplicate: true,
          orderNumber: order.orderNumber,
          shipmentStatus: order.shipment?.status || statusText,
        };
      }
      throw error;
    }

    const setFields: Record<string, unknown> = {
      "shipment.provider": "Shiprocket Lite",
      "shipment.lastSyncedAt": now,
      "shipment.lastError": "",
    };
    if (statusText) setFields["shipment.status"] = statusText;
    if (etd) setFields["shipment.estimatedDeliveryDate"] = etd;
    if (nextAwb) {
      setFields["shipment.awbCode"] = nextAwb;
      setFields["tracking.trackingNumber"] = nextAwb;
    }
    if (courierName) {
      setFields["shipment.courierName"] = courierName;
      setFields["tracking.courier"] = courierName;
    }
    if (nextTrackingUrl) {
      setFields["shipment.trackingUrl"] = nextTrackingUrl;
      setFields["tracking.trackingUrl"] = nextTrackingUrl;
    }

    const updateDoc: Record<string, unknown> = { $set: setFields };
    const pushFields: Record<string, unknown> = {};

    if (statusText && !isDuplicateStatus) {
      pushFields["shipment.shipmentStatusHistory"] = {
        status: statusText,
        activity: `Webhook update: ${statusText}`,
        location: "",
        at: now,
      };
    }

    const mappedOrderStatus = statusText
      ? mapShiprocketStatusToOrderStatus(statusText)
      : null;

    // Protect against out-of-order stale webhooks regressing a delivered order
    const isStaleRegression =
      order.status === "delivered" && mappedOrderStatus === "shipped";
    if (isStaleRegression) {
      return {
        matched: true,
        updated: false,
        orderNumber: order.orderNumber,
        shipmentStatus: order.shipment?.status || "DELIVERED",
      };
    }

    if (
      mappedOrderStatus &&
      mappedOrderStatus !== order.status &&
      isTransitionAllowed(order.status, mappedOrderStatus, order.payment.method)
    ) {
      setFields.status = mappedOrderStatus;
      pushFields.statusHistory = {
        status: mappedOrderStatus,
        note: `Updated via Shiprocket webhook (${statusText})`,
        adminId: null,
        at: now,
      };
    }

    if (statusText.toLowerCase().includes("cancel")) {
      setFields["shipment.cancelledAt"] = now;
    }

    if (Object.keys(pushFields).length > 0) {
      updateDoc.$push = pushFields;
    }

    try {
      await Order.updateOne({ _id: order._id }, updateDoc).exec();
    } catch (error) {
      await WebhookEvent.deleteOne({ eventId: srEventId }).catch(() => {});
      throw error;
    }

    if (statusText && !isDuplicateStatus) {
      const lower = statusText.toLowerCase();
      const milestoneSlug = lower.replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "update";
      const isRtoOrException =
        lower.includes("rto") ||
        lower.includes("undelivered") ||
        lower.includes("failed") ||
        lower.includes("exception");
      void notificationService.notifyShipmentMilestone({
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        userId: order.userId.toString(),
        milestoneKey: `webhook:${milestoneSlug}`,
        title: `Shipment ${statusText}`,
        message: `Order #${order.orderNumber} shipment update: ${statusText}${nextAwb ? ` (AWB: ${nextAwb})` : ""}.`,
        notifyAdmin: isRtoOrException,
      });

      const isCustomerEmailMilestone =
        lower.includes("out for delivery") ||
        (lower.includes("delivered") && !lower.includes("undelivered") && !lower.includes("rto")) ||
        lower.includes("shipped") ||
        lower.includes("picked up");
      if (isCustomerEmailMilestone) {
        void (async () => {
          try {
            const customer = await userDao.findById(order.userId.toString(), true);
            if (customer?.email) {
              await mailerService.sendCustomerTrackingMilestoneEmail({
                orderId: order._id.toString(),
                orderNumber: order.orderNumber,
                toEmail: customer.email,
                customerName:
                  order.shippingAddress?.fullName || customer.name || "Valued Customer",
                statusText,
                courierName: payload.courier_name || order.shipment?.courierName || undefined,
                awbCode: nextAwb || undefined,
                trackingUrl: nextTrackingUrl || undefined,
                eventKey: `webhook:${milestoneSlug}`,
              });
            }
          } catch {
            // Never fail webhook processing on email error
          }
        })();
      }
      if (isRtoOrException) {
        void mailerService
          .sendAdminShipmentExceptionEmail({
            orderId: order._id.toString(),
            orderNumber: order.orderNumber,
            awbCode: nextAwb || undefined,
            statusText,
            eventKey: `webhook:${milestoneSlug}`,
          })
          .catch(() => {});
      }
    }

    return {
      matched: true,
      updated: true,
      orderNumber: order.orderNumber,
      shipmentStatus: statusText || order.shipment?.status || "",
    };
  },

  async checkPincodeServiceability(
    params: {
      deliveryPostcode: string;
      pickupPostcode?: string;
      weightKg?: number;
      cod?: boolean;
    },
    client: ShiprocketClient = defaultShiprocketClient
  ): Promise<ShiprocketServiceabilityResult> {
    const deliveryPostcode = params.deliveryPostcode.trim();
    if (!/^[1-9][0-9]{5}$/.test(deliveryPostcode)) {
      throw new AppError(400, "Please enter a valid 6-digit Indian pincode.", "INVALID_PINCODE");
    }

    const pickupPostcode = (params.pickupPostcode || env.SHIPROCKET_PICKUP_PINCODE).trim();
    if (!/^[1-9][0-9]{5}$/.test(pickupPostcode)) {
      throw new AppError(
        503,
        "Shiprocket pickup pincode is not configured on the server.",
        "SHIPROCKET_PICKUP_PINCODE_MISSING"
      );
    }

    if (!client.checkServiceability) {
      throw new AppError(
        501,
        "Shiprocket serviceability client method is not implemented.",
        "NOT_IMPLEMENTED"
      );
    }

    const weightKg = params.weightKg ?? 0.5;
    const cod = params.cod ?? false;
    const cacheKey = `${pickupPostcode}:${deliveryPostcode}:${weightKg}:${cod ? 1 : 0}`;
    const cached = serviceabilityCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result;
    }

    const token = await client.authenticate();
    const result = await client.checkServiceability(token, {
      pickupPostcode,
      deliveryPostcode,
      weightKg,
      cod,
    });
    serviceabilityCache.set(cacheKey, {
      result,
      expiresAt: Date.now() + SERVICEABILITY_TTL_MS,
    });
    return result;
  },

  async assignAwbForOrder(
    orderId: string,
    ctx: AdminContext,
    options: { courierId?: number } = {},
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }
    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }
    const shipmentId = order.shipment?.shipmentId || "";
    if (!shipmentId) {
      throw new AppError(
        400,
        "Create a Shiprocket shipment before assigning an AWB.",
        "SHIPMENT_NOT_FOUND"
      );
    }
    if (order.shipment?.awbCode) {
      return {
        order: await orderDao.findById(orderId),
        created: false,
      };
    }
    if (!client.assignAwb) {
      throw new AppError(501, "Shiprocket AWB client method is not implemented.", "NOT_IMPLEMENTED");
    }

    try {
      const token = await client.authenticate();
      const awbResult = await client.assignAwb(token, {
        shipmentId,
        courierId: options.courierId,
      });

      const now = new Date();
      const trackingUrl = `https://shiprocket.co/tracking/${awbResult.awbCode}`;
      const courierName = awbResult.courierName || order.shipment?.courierName || "Shiprocket Lite";

      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "shipment.awbCode": awbResult.awbCode,
            "shipment.courierName": courierName,
            "shipment.status": awbResult.status || "AWB_ASSIGNED",
            "shipment.trackingUrl": trackingUrl,
            "shipment.lastSyncedAt": now,
            "shipment.lastError": "",
            "tracking.courier": courierName,
            "tracking.trackingNumber": awbResult.awbCode,
            "tracking.trackingUrl": trackingUrl,
          },
          $push: {
            "shipment.shipmentStatusHistory": {
              status: awbResult.status || "AWB_ASSIGNED",
              activity: `AWB assigned (${awbResult.awbCode}) via ${courierName}`,
              location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
              at: now,
            },
          },
        }
      ).exec();

      await auditLogService.record({
        adminId: ctx.adminId,
        action: "ORDER_SHIPROCKET_AWB_ASSIGN",
        entityType: "order",
        entityId: orderId,
        before: { awbCode: "" },
        after: { awbCode: awbResult.awbCode, courierName },
        ip: ctx.ip,
      });

      void notificationService.notifyShipmentMilestone({
        orderId,
        orderNumber: order.orderNumber,
        userId: order.userId.toString(),
        milestoneKey: `awb:${awbResult.awbCode}`,
        title: "AWB Assigned",
        message: `Courier ${courierName} assigned to order #${order.orderNumber} (AWB: ${awbResult.awbCode}).`,
      });

      void (async () => {
        try {
          const customer = await userDao.findById(order.userId.toString(), true);
          if (customer?.email) {
            await mailerService.sendCustomerTrackingMilestoneEmail({
              orderId,
              orderNumber: order.orderNumber,
              toEmail: customer.email,
              customerName:
                order.shippingAddress?.fullName || customer.name || "Valued Customer",
              statusText: "AWB Assigned & Ready for Dispatch",
              courierName,
              awbCode: awbResult.awbCode,
              trackingUrl,
              eventKey: `awb:${awbResult.awbCode}`,
            });
          }
        } catch {
          // Never fail AWB assignment on email error
        }
      })();

      return {
        order: await orderDao.findById(orderId),
        created: true,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket AWB error";
      await Order.updateOne(
        { _id: order._id },
        { $set: { "shipment.lastError": safeMsg } }
      ).exec();
      throw error;
    }
  },

  async generateLabelForOrder(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }
    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }
    const shipmentId = order.shipment?.shipmentId || "";
    if (!shipmentId) {
      throw new AppError(
        400,
        "Create a Shiprocket shipment before generating a shipping label.",
        "SHIPMENT_NOT_FOUND"
      );
    }
    if (order.shipment?.labelUrl) {
      return {
        order: await orderDao.findById(orderId),
        labelUrl: order.shipment.labelUrl,
        created: false,
      };
    }
    if (!client.generateLabel) {
      throw new AppError(501, "Shiprocket label client method is not implemented.", "NOT_IMPLEMENTED");
    }

    try {
      const token = await client.authenticate();
      const result = await client.generateLabel(token, [shipmentId]);
      const now = new Date();

      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "shipment.labelUrl": result.labelUrl,
            "shipment.lastSyncedAt": now,
            "shipment.lastError": "",
          },
        }
      ).exec();

      await auditLogService.record({
        adminId: ctx.adminId,
        action: "ORDER_SHIPROCKET_LABEL",
        entityType: "order",
        entityId: orderId,
        before: { labelUrl: "" },
        after: { labelUrl: result.labelUrl },
        ip: ctx.ip,
      });

      return {
        order: await orderDao.findById(orderId),
        labelUrl: result.labelUrl,
        created: true,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket label error";
      await Order.updateOne(
        { _id: order._id },
        { $set: { "shipment.lastError": safeMsg } }
      ).exec();
      throw error;
    }
  },

  async generateManifestForOrder(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }
    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }
    const shipmentId = order.shipment?.shipmentId || "";
    if (!shipmentId) {
      throw new AppError(
        400,
        "Create a Shiprocket shipment before generating a manifest.",
        "SHIPMENT_NOT_FOUND"
      );
    }
    if (order.shipment?.manifestUrl) {
      return {
        order: await orderDao.findById(orderId),
        manifestUrl: order.shipment.manifestUrl,
        created: false,
      };
    }
    if (!client.generateManifest) {
      throw new AppError(501, "Shiprocket manifest client method is not implemented.", "NOT_IMPLEMENTED");
    }

    try {
      const token = await client.authenticate();
      const result = await client.generateManifest(token, [shipmentId]);
      const now = new Date();

      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "shipment.manifestUrl": result.manifestUrl,
            "shipment.lastSyncedAt": now,
            "shipment.lastError": "",
          },
        }
      ).exec();

      await auditLogService.record({
        adminId: ctx.adminId,
        action: "ORDER_SHIPROCKET_MANIFEST",
        entityType: "order",
        entityId: orderId,
        before: { manifestUrl: "" },
        after: { manifestUrl: result.manifestUrl },
        ip: ctx.ip,
      });

      return {
        order: await orderDao.findById(orderId),
        manifestUrl: result.manifestUrl,
        created: true,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket manifest error";
      await Order.updateOne(
        { _id: order._id },
        { $set: { "shipment.lastError": safeMsg } }
      ).exec();
      throw error;
    }
  },

  async cancelShipmentForOrder(
    orderId: string,
    ctx: AdminContext,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }
    const order = await Order.findById(orderId).exec();
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }
    if (order.status === "delivered") {
      throw new AppError(
        400,
        "Cannot cancel shipment for an order that is already delivered.",
        "SHIPMENT_CANCEL_NOT_ALLOWED"
      );
    }
    const awbCode = order.shipment?.awbCode || "";
    const shiprocketOrderId = order.shipment?.shiprocketOrderId || "";
    if (!awbCode && !shiprocketOrderId) {
      throw new AppError(
        400,
        "No Shiprocket shipment or order ID found to cancel.",
        "SHIPMENT_NOT_FOUND"
      );
    }
    if (order.shipment?.status === "CANCELLED") {
      return {
        order: await orderDao.findById(orderId),
        cancelled: false,
      };
    }
    if (!client.cancelShipment) {
      throw new AppError(501, "Shiprocket cancel client method is not implemented.", "NOT_IMPLEMENTED");
    }

    try {
      const token = await client.authenticate();
      await client.cancelShipment(token, { awbCode: awbCode || undefined, shiprocketOrderId: shiprocketOrderId || undefined });
      const now = new Date();

      await Order.updateOne(
        { _id: order._id },
        {
          $set: {
            "shipment.status": "CANCELLED",
            "shipment.cancelledAt": now,
            "shipment.lastSyncedAt": now,
            "shipment.lastError": "",
          },
          $push: {
            "shipment.shipmentStatusHistory": {
              status: "CANCELLED",
              activity: "Shipment cancelled in Shiprocket",
              location: env.SHIPROCKET_PICKUP_LOCATION || "Primary",
              at: now,
            },
          },
        }
      ).exec();

      await auditLogService.record({
        adminId: ctx.adminId,
        action: "ORDER_SHIPROCKET_CANCEL",
        entityType: "order",
        entityId: orderId,
        before: { status: order.shipment?.status || "" },
        after: { status: "CANCELLED" },
        ip: ctx.ip,
      });

      return {
        order: await orderDao.findById(orderId),
        cancelled: true,
      };
    } catch (error) {
      const safeMsg =
        error instanceof Error ? error.message.slice(0, 240) : "Shiprocket cancel error";
      await Order.updateOne(
        { _id: order._id },
        { $set: { "shipment.lastError": safeMsg } }
      ).exec();
      throw error;
    }
  },

  async syncOrderTrackingForCustomer(
    userId: string,
    orderId: string,
    client: ShiprocketClient = defaultShiprocketClient
  ) {
    if (!mongoose.isValidObjectId(orderId)) {
      throw new AppError(400, "Invalid order ID", "INVALID_ID");
    }

    const order = await orderDao.findByUserAndId(userId, orderId);
    if (!order) {
      throw new AppError(404, "Order not found", "ORDER_NOT_FOUND");
    }

    const lastSynced = order.shipment?.lastSyncedAt
      ? new Date(order.shipment.lastSyncedAt).getTime()
      : 0;
    const cooldownMs = 60_000;
    if (lastSynced && Date.now() - lastSynced < cooldownMs) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((cooldownMs - (Date.now() - lastSynced)) / 1000)
      );
      throw new AppError(
        429,
        `Tracking was recently refreshed. Please try again in ${retryAfterSeconds}s.`,
        "TRACKING_REFRESH_COOLDOWN",
        undefined,
        retryAfterSeconds
      );
    }

    const awbCode = order.shipment?.awbCode || order.tracking?.trackingNumber || "";
    const shipmentId = order.shipment?.shipmentId || "";
    if (!awbCode && !shipmentId) {
      throw new AppError(
        400,
        "Tracking is not available yet for this order.",
        "TRACKING_NOT_READY"
      );
    }

    const token = await client.authenticate();
    const tracked = await client.trackByAwbOrShipment(token, {
      awbCode: awbCode || undefined,
      shipmentId: shipmentId || undefined,
    });

    const now = new Date();
    const nextAwb = tracked.awbCode || awbCode;
    const nextCourier =
      tracked.courierName || order.shipment?.courierName || "Shiprocket Lite";
    const nextTrackingUrl =
      tracked.trackingUrl ||
      order.shipment?.trackingUrl ||
      (nextAwb ? `https://shiprocket.co/tracking/${nextAwb}` : "");
    const nextShipmentStatus =
      tracked.currentStatus || order.shipment?.status || "SYNCED";

    const updateOps: Record<string, unknown> = {
      $set: {
        "shipment.status": nextShipmentStatus,
        "shipment.courierName": nextCourier,
        "shipment.awbCode": nextAwb,
        "shipment.trackingUrl": nextTrackingUrl,
        "shipment.lastSyncedAt": now,
        "shipment.lastError": "",
        ...(nextAwb
          ? {
              "tracking.courier": nextCourier,
              "tracking.trackingNumber": nextAwb,
              "tracking.trackingUrl": nextTrackingUrl,
            }
          : {}),
      },
    };
    if (tracked.scans && tracked.scans.length > 0) {
      (updateOps.$set as Record<string, unknown>)["shipment.shipmentStatusHistory"] =
        tracked.scans;
    }

    const mappedOrderStatus = mapShiprocketStatusToOrderStatus(nextShipmentStatus);
    const isStaleOrCancelled =
      (order.status === "delivered" && mappedOrderStatus === "shipped") ||
      nextShipmentStatus.toUpperCase().includes("CANCEL") ||
      order.shipment?.status === "CANCELLED";
    if (
      !isStaleOrCancelled &&
      mappedOrderStatus &&
      mappedOrderStatus !== order.status &&
      isTransitionAllowed(order.status, mappedOrderStatus, order.payment.method)
    ) {
      (updateOps.$set as Record<string, unknown>).status = mappedOrderStatus;
      updateOps.$push = {
        statusHistory: {
          status: mappedOrderStatus,
          note: `Synced from Shiprocket Lite (${nextShipmentStatus})`,
          adminId: null,
          at: now,
        },
      };
    }

    await Order.updateOne({ _id: order._id }, updateOps).exec();
    return orderDao.findByUserAndId(userId, orderId);
  },

  async listAdminShipments(query: {
    page?: number;
    limit?: number;
    status?: string;
    courier?: string;
    awb?: string;
    orderNumber?: string;
    bucket?: "all" | "delayed" | "failed" | "rto";
    from?: string;
    to?: string;
  }) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const filter: Record<string, unknown> = {
      $or: [
        { "shipment.shipmentId": { $nin: ["", null] } },
        { "shipment.shiprocketOrderId": { $nin: ["", null] } },
        { "shipment.awbCode": { $nin: ["", null] } },
        { "shipment.lastError": { $nin: ["", null] } },
      ],
    };

    if (query.status?.trim()) {
      filter["shipment.status"] = new RegExp(escapeRegex(query.status.trim()), "i");
    }
    if (query.courier?.trim()) {
      filter["shipment.courierName"] = new RegExp(escapeRegex(query.courier.trim()), "i");
    }
    if (query.awb?.trim()) {
      filter["shipment.awbCode"] = new RegExp(escapeRegex(query.awb.trim()), "i");
    }
    if (query.orderNumber?.trim()) {
      filter.orderNumber = new RegExp(escapeRegex(query.orderNumber.trim()), "i");
    }
    if (query.from || query.to) {
      const createdAt: Record<string, Date> = {};
      if (query.from) {
        const d = new Date(query.from);
        if (!Number.isNaN(d.getTime())) createdAt.$gte = d;
      }
      if (query.to) {
        const d = new Date(query.to);
        if (!Number.isNaN(d.getTime())) createdAt.$lte = d;
      }
      if (Object.keys(createdAt).length > 0) {
        filter.createdAt = createdAt;
      }
    }

    if (query.bucket === "failed") {
      filter["shipment.lastError"] = { $nin: ["", null] };
    } else if (query.bucket === "rto") {
      filter["shipment.status"] = /rto/i;
    } else if (query.bucket === "delayed") {
      const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      filter.status = { $in: ["packed", "shipped"] };
      filter.createdAt = { ...(filter.createdAt as object | undefined), $lte: threeDaysAgo };
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Order.find(filter)
        .select(
          "orderNumber status payment.method payment.status shippingAddress.fullName shippingAddress.city shippingAddress.pincode totalPaise shippingPaise shipment tracking createdAt"
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      Order.countDocuments(filter).exec(),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  },
};
