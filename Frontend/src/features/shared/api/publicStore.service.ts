import { ApiError, apiRequest } from "./apiClient";
import { registerStorefrontCacheInvalidator } from "./storefrontSync";

export interface PublicStoreSettings {
  storeName: string;
  supportEmail: string;
  whatsappNumber: string;
  supportHours: string;
  shippingProvider?: string;
  shippingFlatRatePaise: number;
  freeShippingAbovePaise: number;
  platformFeePaise?: number;
  gstNumber: string;
  announcementText: string;
  socialLinks: {
    instagram: string;
    facebook: string;
    pinterest: string;
    youtube: string;
  };
}

export interface PublicBanner {
  _id: string;
  title: string;
  subtitle: string;
  link: string;
  placement: "hero" | "strip";
  sortOrder: number;
  image?: { url: string } | null;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface PublicCategory {
  name: string;
  slug: string;
  sortOrder: number;
  image?: { url: string } | null;
}

export interface PublicCollection {
  name: string;
  slug: string;
  description: string;
  banner?: { url: string } | null;
}

export type ContentSectionType =
  | "heading"
  | "rich_text"
  | "image"
  | "image_text"
  | "text_image"
  | "list"
  | "highlight";

export interface PublicContentSection {
  id: string;
  type: ContentSectionType;
  heading?: string;
  body?: string;
  image?: { url: string; publicId?: string; alt?: string } | null;
  items?: string[];
  order: number;
}

export interface PublicContentPage {
  _id?: string;
  slug: string;
  title: string;
  metaTitle?: string;
  metaDescription?: string;
  body: string;
  sections?: PublicContentSection[];
  publishedAt?: string | null;
  updatedAt?: string;
}

export interface PublicFaq {
  _id?: string;
  question: string;
  answer: string;
  category?: string;
  order: number;
}

export const DEFAULT_PUBLIC_SETTINGS: PublicStoreSettings = {
  storeName: "Ishani Collection",
  supportEmail: "",
  whatsappNumber: "",
  supportHours: "",
  shippingProvider: "Shiprocket Lite",
  shippingFlatRatePaise: 7900,
  freeShippingAbovePaise: 250000,
  platformFeePaise: 0,
  gstNumber: "",
  announcementText: "",
  socialLinks: {
    instagram: "",
    facebook: "",
    pinterest: "",
    youtube: "",
  },
};

const BANNERS_CACHE_TTL_MS = 15_000;
const DEFAULT_SETTINGS_CACHE_TTL_MS = 45_000;
let settingsCacheTtlMs = DEFAULT_SETTINGS_CACHE_TTL_MS;
let cachedSettings: PublicStoreSettings | null = null;
let cachedSettingsAt = 0;
let inFlightSettings: Promise<PublicStoreSettings> | null = null;
let cachedBanners: PublicBanner[] | null = null;
let cachedBannersAt = 0;
let inFlightBanners: Promise<PublicBanner[]> | null = null;

export function setSettingsCacheTtlForTests(ttlMs = DEFAULT_SETTINGS_CACHE_TTL_MS): void {
  settingsCacheTtlMs = ttlMs;
}

export function invalidatePublicSettingsCache(): void {
  cachedSettings = null;
  cachedSettingsAt = 0;
}

export function invalidatePublicBannersCache(): void {
  cachedBanners = null;
  cachedBannersAt = 0;
}

export function invalidatePublicStoreCache(): void {
  invalidatePublicSettingsCache();
  invalidatePublicBannersCache();
}

registerStorefrontCacheInvalidator("settings", invalidatePublicSettingsCache);
registerStorefrontCacheInvalidator("banners", invalidatePublicBannersCache);

export async function getPublicSettings(force = false): Promise<PublicStoreSettings> {
  if (!force && cachedSettings && Date.now() - cachedSettingsAt < settingsCacheTtlMs) {
    return cachedSettings;
  }
  if (!force && inFlightSettings) {
    return inFlightSettings;
  }

  inFlightSettings = apiRequest<{ settings?: Partial<PublicStoreSettings> }>(
    "/api/public/settings",
    { method: "GET" }
  )
    .then((data) => {
      const s = data?.settings ?? {};
      const merged: PublicStoreSettings = {
        storeName: s.storeName || DEFAULT_PUBLIC_SETTINGS.storeName,
        supportEmail: s.supportEmail ?? "",
        whatsappNumber: s.whatsappNumber ?? "",
        supportHours: s.supportHours ?? "",
        shippingProvider:
          typeof s.shippingProvider === "string" && s.shippingProvider.trim()
            ? s.shippingProvider
            : DEFAULT_PUBLIC_SETTINGS.shippingProvider,
        shippingFlatRatePaise:
          typeof s.shippingFlatRatePaise === "number"
            ? s.shippingFlatRatePaise
            : DEFAULT_PUBLIC_SETTINGS.shippingFlatRatePaise,
        freeShippingAbovePaise:
          typeof s.freeShippingAbovePaise === "number"
            ? s.freeShippingAbovePaise
            : DEFAULT_PUBLIC_SETTINGS.freeShippingAbovePaise,
        platformFeePaise: 0,
        gstNumber: s.gstNumber ?? "",
        announcementText: s.announcementText ?? "",
        socialLinks: {
          instagram: s.socialLinks?.instagram ?? "",
          facebook: s.socialLinks?.facebook ?? "",
          pinterest: s.socialLinks?.pinterest ?? "",
          youtube: s.socialLinks?.youtube ?? "",
        },
      };
      cachedSettings = merged;
      cachedSettingsAt = Date.now();
      return merged;
    })
    .finally(() => {
      inFlightSettings = null;
    });

  return inFlightSettings;
}

export async function getPublicBanners(force = false): Promise<PublicBanner[]> {
  const now = Date.now();
  const hasExpiredCachedBanner =
    cachedBanners?.some((b) => b.endsAt && new Date(b.endsAt).getTime() <= now) ?? false;

  if (
    !force &&
    cachedBanners &&
    !hasExpiredCachedBanner &&
    now - cachedBannersAt < BANNERS_CACHE_TTL_MS
  ) {
    return cachedBanners;
  }
  if (!force && inFlightBanners) {
    return inFlightBanners;
  }
  inFlightBanners = apiRequest<{ items?: PublicBanner[] }>("/api/public/banners", {
    method: "GET",
  })
    .then((res) => {
      const items = res.items ?? [];
      cachedBanners = items;
      cachedBannersAt = Date.now();
      return items;
    })
    .finally(() => {
      inFlightBanners = null;
    });
  return inFlightBanners;
}

let inFlightCategories: Promise<PublicCategory[]> | null = null;
let inFlightCollections: Promise<PublicCollection[]> | null = null;

export async function getPublicCategories(): Promise<PublicCategory[]> {
  if (inFlightCategories) {
    return inFlightCategories;
  }
  inFlightCategories = apiRequest<{ items?: PublicCategory[] }>("/api/public/categories", {
    method: "GET",
  })
    .then((res) =>
      [...(res.items ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    )
    .finally(() => {
      inFlightCategories = null;
    });
  return inFlightCategories;
}

export async function getPublicCollections(): Promise<PublicCollection[]> {
  if (inFlightCollections) {
    return inFlightCollections;
  }
  inFlightCollections = apiRequest<{ items?: PublicCollection[] }>("/api/public/collections", {
    method: "GET",
  })
    .then((res) => res.items ?? [])
    .finally(() => {
      inFlightCollections = null;
    });
  return inFlightCollections;
}

export async function getPublicContentPage(slug: string): Promise<PublicContentPage | null> {
  try {
    const res = await apiRequest<{ page?: PublicContentPage }>(
      `/api/public/pages/${encodeURIComponent(slug)}`,
      { method: "GET" }
    );
    return res.page ?? null;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function getPublicFaqs(): Promise<PublicFaq[]> {
  const res = await apiRequest<{ items?: PublicFaq[] }>("/api/public/faqs", {
    method: "GET",
  });
  return res.items ?? [];
}

export interface NewsletterSubscribeResponse {
  alreadySubscribed: boolean;
  status: "subscribed";
  message: string;
}

export async function subscribeNewsletter(
  email: string
): Promise<NewsletterSubscribeResponse> {
  return apiRequest<NewsletterSubscribeResponse>("/api/public/newsletter", {
    method: "POST",
    body: { email },
  });
}

export interface ContactInquirySubmitResponse {
  success: boolean;
  inquiry: { id: string; status: string; createdAt: string };
  message: string;
}

export async function submitContactInquiry(body: {
  name: string;
  email: string;
  subject: string;
  message: string;
  website?: string;
}): Promise<ContactInquirySubmitResponse> {
  return apiRequest<ContactInquirySubmitResponse>("/api/public/contact", {
    method: "POST",
    body,
  });
}

export interface ShippingCourierOption {
  courierCompanyId: number;
  courierName: string;
  rate: number;
  etd: string;
  estimatedDeliveryDays: string;
  codAvailable: boolean;
}

export interface ShippingServiceabilityResponse {
  configured: boolean;
  pincode: string;
  serviceable: boolean | null;
  recommendedCourierId?: number | null;
  couriers: ShippingCourierOption[];
  message?: string;
}

export async function checkShippingServiceability(
  pincode: string,
  cod: boolean
): Promise<ShippingServiceabilityResponse> {
  const qs = new URLSearchParams({
    pincode: pincode.trim(),
    cod: cod ? "1" : "0",
  });
  return apiRequest<ShippingServiceabilityResponse>(
    `/api/public/shipping/serviceability?${qs.toString()}`,
    { method: "GET" }
  );
}

export function formatPaiseToInr(paise: number): string {
  const rupees = Math.round((paise || 0) / 100);
  return `\u20B9${rupees.toLocaleString("en-IN")}`;
}
