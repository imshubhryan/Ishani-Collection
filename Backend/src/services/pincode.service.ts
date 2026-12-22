import { env } from "../config/env";
import { AppError } from "../types/common";
import {
  defaultShiprocketClient,
  type ShiprocketClient,
} from "./shiprocket.service";

export interface PostOfficeEntry {
  name: string;
  branchType: string;
  deliveryStatus: string;
  circle: string;
  district: string;
  division: string;
  region: string;
  block: string;
  state: string;
}

export interface PincodeLookupResult {
  pincode: string;
  state: string;
  stateCode?: string;
  district: string | null;
  city: string;
  postOffices: PostOfficeEntry[];
  multiplePostOffices: boolean;
  suggestedLocality: string | null;
  provider: "IndiaPost" | "Shiprocket";
}

interface IndiaPostRawOffice {
  Name?: string;
  BranchType?: string;
  DeliveryStatus?: string;
  Circle?: string;
  District?: string;
  Division?: string;
  Region?: string;
  Block?: string;
  State?: string;
}

interface IndiaPostResponseItem {
  Status?: string;
  Message?: string;
  PostOffice?: IndiaPostRawOffice[] | null;
}

export interface PincodeLookupDeps {
  fetchImpl?: typeof fetch;
  shiprocketClient?: Pick<ShiprocketClient, "authenticate" | "getPostcodeDetails">;
  isShiprocketConfigured?: boolean;
}

const PINCODE_RE = /^[1-9]\d{5}$/;
const CACHE_TTL_MS = 15 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 5000;

const pincodeCache = new Map<
  string,
  { result: PincodeLookupResult; expiresAt: number }
>();

export function resetPincodeCacheForTests(): void {
  pincodeCache.clear();
}

function pickCityName(offices: PostOfficeEntry[]): string {
  const first = offices[0];
  if (!first) return "";
  if (first.block && first.block.toUpperCase() !== "NA") {
    return first.block;
  }
  if (first.division && first.division.toUpperCase() !== "NA") {
    return first.division;
  }
  return first.district;
}

async function lookupFromIndiaPost(
  pincode: string,
  fetchImpl: typeof fetch
): Promise<PincodeLookupResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);

  try {
    const response = await fetchImpl(
      `https://api.postalpincode.in/pincode/${pincode}`,
      {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      throw new AppError(
        503,
        "Postal PIN lookup service is temporarily unavailable.",
        "PINCODE_LOOKUP_UNAVAILABLE"
      );
    }

    const payload = (await response.json()) as IndiaPostResponseItem[];
    const firstRecord = Array.isArray(payload) ? payload[0] : undefined;
    const rawOffices = Array.isArray(firstRecord?.PostOffice)
      ? firstRecord.PostOffice
      : [];

    if (!firstRecord || firstRecord.Status !== "Success" || rawOffices.length === 0) {
      if (firstRecord?.Status === "Error") {
        throw new AppError(
          404,
          `No Indian postal records found for PIN code ${pincode}. Please verify the PIN code or enter your address manually.`,
          "PINCODE_NOT_FOUND"
        );
      }
      throw new AppError(
        503,
        "Postal PIN lookup returned an unexpected response.",
        "PINCODE_LOOKUP_UNAVAILABLE"
      );
    }

    const postOffices: PostOfficeEntry[] = rawOffices
      .map((po) => ({
        name: String(po.Name || "").trim(),
        branchType: String(po.BranchType || "").trim(),
        deliveryStatus: String(po.DeliveryStatus || "").trim(),
        circle: String(po.Circle || "").trim(),
        district: String(po.District || "").trim(),
        division: String(po.Division || "").trim(),
        region: String(po.Region || "").trim(),
        block: String(po.Block || "").trim(),
        state: String(po.State || "").trim(),
      }))
      .filter((po) => po.name.length > 0);

    if (postOffices.length === 0) {
      throw new AppError(
        404,
        `No Indian postal records found for PIN code ${pincode}.`,
        "PINCODE_NOT_FOUND"
      );
    }

    const primary = postOffices[0];
    const multiplePostOffices = postOffices.length > 1;
    return {
      pincode,
      state: primary.state,
      district: primary.district || null,
      city: pickCityName(postOffices),
      postOffices,
      multiplePostOffices,
      suggestedLocality: multiplePostOffices ? null : primary.name,
      provider: "IndiaPost",
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(
      503,
      "Postal PIN lookup timed out or is unavailable.",
      "PINCODE_LOOKUP_UNAVAILABLE"
    );
  } finally {
    clearTimeout(timer);
  }
}

async function lookupFromShiprocketFallback(
  pincode: string,
  shiprocketClient: Pick<ShiprocketClient, "authenticate" | "getPostcodeDetails">
): Promise<PincodeLookupResult> {
  if (!shiprocketClient.getPostcodeDetails) {
    throw new AppError(
      503,
      "Postal PIN lookup service is temporarily unavailable. You can enter city, district, and state manually.",
      "PINCODE_LOOKUP_UNAVAILABLE"
    );
  }

  try {
    const token = await shiprocketClient.authenticate();
    const details = await shiprocketClient.getPostcodeDetails(token, pincode);
    if (!details) {
      throw new AppError(
        404,
        `No Indian postal records found for PIN code ${pincode}. Please verify the PIN code or enter your address manually.`,
        "PINCODE_NOT_FOUND"
      );
    }

    const postOffices: PostOfficeEntry[] = details.localities.map((name) => ({
      name,
      branchType: "",
      deliveryStatus: "",
      circle: "",
      district: "",
      division: "",
      region: "",
      block: "",
      state: details.state,
    }));

    const multiplePostOffices = postOffices.length > 1;
    return {
      pincode: details.postcode || pincode,
      state: details.state,
      stateCode: details.stateCode,
      // Shiprocket postcode details do not provide a distinct district; never invent it
      district: null,
      city: details.city,
      postOffices,
      multiplePostOffices,
      suggestedLocality: multiplePostOffices ? null : (postOffices[0]?.name ?? null),
      provider: "Shiprocket",
    };
  } catch (err) {
    if (err instanceof AppError && err.code === "PINCODE_NOT_FOUND") {
      throw err;
    }
    throw new AppError(
      503,
      "Postal PIN lookup service is temporarily unavailable. You can enter city, district, and state manually.",
      "PINCODE_LOOKUP_UNAVAILABLE"
    );
  }
}

export async function lookupIndianPincode(
  rawPincode: string,
  depsOrFetch: PincodeLookupDeps | typeof fetch = {}
): Promise<PincodeLookupResult> {
  const deps: PincodeLookupDeps =
    typeof depsOrFetch === "function" ? { fetchImpl: depsOrFetch } : depsOrFetch;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const shiprocketClient = deps.shiprocketClient ?? defaultShiprocketClient;
  const isShiprocketConfigured =
    deps.isShiprocketConfigured ??
    Boolean(env.SHIPROCKET_EMAIL && env.SHIPROCKET_PASSWORD);

  const pincode = rawPincode.trim();
  if (!PINCODE_RE.test(pincode)) {
    throw new AppError(
      400,
      "Enter a valid 6-digit Indian PIN code.",
      "INVALID_PINCODE"
    );
  }

  const cached = pincodeCache.get(pincode);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  try {
    const primaryResult = await lookupFromIndiaPost(pincode, fetchImpl);
    pincodeCache.set(pincode, {
      result: primaryResult,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return primaryResult;
  } catch (primaryErr) {
    if (primaryErr instanceof AppError && primaryErr.code === "PINCODE_NOT_FOUND") {
      throw primaryErr;
    }

    if (!isShiprocketConfigured) {
      throw new AppError(
        503,
        "Postal PIN lookup service is temporarily unavailable. You can enter city, district, and state manually.",
        "PINCODE_LOOKUP_UNAVAILABLE"
      );
    }

    const fallbackResult = await lookupFromShiprocketFallback(
      pincode,
      shiprocketClient
    );
    pincodeCache.set(pincode, {
      result: fallbackResult,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return fallbackResult;
  }
}
