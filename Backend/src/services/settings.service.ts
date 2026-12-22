import { settingsDao } from "../dao/settings.dao";
import { emitStorefrontInvalidation } from "../realtime/socket";
import type { SettingsUpdateBody } from "../validators/phase5.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";

export const settingsService = {
  async getAdminSettings() {
    return settingsDao.getOrCreate();
  },

  async updateSettings(body: SettingsUpdateBody, ctx: AdminContext) {
    const previous = await settingsDao.getOrCreate();
    const updated = await settingsDao.upsert({
      storeName: body.storeName,
      supportEmail: body.supportEmail,
      whatsappNumber: body.whatsappNumber,
      supportHours: body.supportHours,
      shippingProvider: body.shippingProvider ?? previous.shippingProvider ?? "Shiprocket Lite",
      baseCourierCostPaise:
        body.baseCourierCostPaise ?? previous.baseCourierCostPaise ?? 5000,
      shippingFlatRatePaise: body.shippingFlatRatePaise,
      freeShippingAbovePaise: body.freeShippingAbovePaise,
      platformFeePaise: 0, // Platform fee must always remain ₹0
      gstNumber: body.gstNumber,
      lowStockThreshold: body.lowStockThreshold,
      socialLinks: {
        instagram: body.socialLinks.instagram ?? "",
        facebook: body.socialLinks.facebook ?? "",
        pinterest: body.socialLinks.pinterest ?? "",
        youtube: body.socialLinks.youtube ?? "",
      },
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "SETTINGS_UPDATE",
      entityType: "settings",
      entityId: "store_settings",
      before: {
        storeName: previous.storeName,
        shippingFlatRatePaise: previous.shippingFlatRatePaise,
        freeShippingAbovePaise: previous.freeShippingAbovePaise,
        lowStockThreshold: previous.lowStockThreshold,
      },
      after: {
        storeName: updated.storeName,
        shippingFlatRatePaise: updated.shippingFlatRatePaise,
        freeShippingAbovePaise: updated.freeShippingAbovePaise,
        lowStockThreshold: updated.lowStockThreshold,
      },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("settings");
    return updated;
  },

  async getPublicSettings() {
    const s = await settingsDao.getOrCreate();
    return {
      storeName: s.storeName,
      supportEmail: s.supportEmail,
      whatsappNumber: s.whatsappNumber,
      supportHours: s.supportHours,
      shippingProvider: s.shippingProvider || "Shiprocket Lite",
      shippingFlatRatePaise: s.shippingFlatRatePaise,
      freeShippingAbovePaise: s.freeShippingAbovePaise,
      platformFeePaise: 0,
      gstNumber: s.gstNumber,
      announcementText: s.announcementText,
      socialLinks: s.socialLinks,
    };
  },
};
