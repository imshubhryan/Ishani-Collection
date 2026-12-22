import mongoose from "mongoose";
import { bannerDao } from "../dao/banner.dao";
import { Banner } from "../models/banner.model";
import { emitStorefrontInvalidation } from "../realtime/socket";
import { AppError } from "../types/common";
import type {
  AnnouncementUpdateBody,
  BannerCreateBody,
  BannerUpdateBody,
} from "../validators/phase4.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { cleanupReplacedImage } from "./cloudinaryCleanup.helper";

export const marketingService = {
  async listBanners() {
    return bannerDao.findAll();
  },

  async createBanner(body: BannerCreateBody, ctx: AdminContext) {
    const placement = body.placement ?? "hero";
    const isActive = body.isActive ?? true;
    const image = body.image ?? null;

    if (placement === "hero" && !image) {
      throw new AppError(400, "Banner image is required for hero banners", "VALIDATION_ERROR");
    }

    if (placement === "strip" && isActive) {
      await Banner.updateMany(
        { placement: "strip", isActive: true },
        { $set: { isActive: false } }
      ).exec();
    }

    const created = await bannerDao.create({
      image,
      title: body.title,
      subtitle: body.subtitle ?? "",
      link: body.link ?? "",
      placement,
      sortOrder: body.sortOrder ?? 0,
      isActive,
      startsAt: body.startsAt ? new Date(body.startsAt) : null,
      endsAt: body.endsAt ? new Date(body.endsAt) : null,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "BANNER_CREATE",
      entityType: "banner",
      entityId: created._id.toString(),
      before: null,
      after: { title: created.title, placement: created.placement, isActive: created.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("banners");
    return created;
  },

  async updateBanner(id: string, body: BannerUpdateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid banner ID", "INVALID_ID");
    }

    const existing = await bannerDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Banner not found", "NOT_FOUND");
    }

    const nextPlacement = body.placement ?? existing.placement;
    const nextIsActive = body.isActive ?? existing.isActive;
    const nextImage = body.image !== undefined ? body.image : existing.image;

    if (nextPlacement === "hero" && !nextImage) {
      throw new AppError(400, "Banner image is required for hero banners", "VALIDATION_ERROR");
    }

    const nextStartsAt =
      body.startsAt !== undefined
        ? body.startsAt
          ? new Date(body.startsAt)
          : null
        : existing.startsAt ?? null;
    const nextEndsAt =
      body.endsAt !== undefined
        ? body.endsAt
          ? new Date(body.endsAt)
          : null
        : existing.endsAt ?? null;

    if (nextStartsAt && nextEndsAt && nextEndsAt <= nextStartsAt) {
      throw new AppError(
        400,
        "End date and time must be later than start date and time",
        "VALIDATION_ERROR"
      );
    }

    if (nextPlacement === "strip" && nextIsActive) {
      await Banner.updateMany(
        { _id: { $ne: existing._id }, placement: "strip", isActive: true },
        { $set: { isActive: false } }
      ).exec();
    }

    const updates: Record<string, unknown> = {};
    if (body.image !== undefined) updates.image = body.image;
    if (body.title !== undefined) updates.title = body.title;
    if (body.subtitle !== undefined) updates.subtitle = body.subtitle;
    if (body.link !== undefined) updates.link = body.link;
    if (body.placement !== undefined) updates.placement = body.placement;
    if (body.sortOrder !== undefined) updates.sortOrder = body.sortOrder;
    if (body.isActive !== undefined) updates.isActive = body.isActive;
    if (body.startsAt !== undefined) updates.startsAt = body.startsAt ? new Date(body.startsAt) : null;
    if (body.endsAt !== undefined) updates.endsAt = body.endsAt ? new Date(body.endsAt) : null;

    const updated = await bannerDao.updateById(id, updates);
    if (!updated) {
      throw new AppError(404, "Banner not found", "NOT_FOUND");
    }

    const oldBannerPublicId = existing.image?.publicId?.trim();
    const newBannerPublicId = updated.image?.publicId?.trim();
    if (
      body.image !== undefined &&
      oldBannerPublicId &&
      oldBannerPublicId !== newBannerPublicId
    ) {
      await cleanupReplacedImage({
        publicId: oldBannerPublicId,
        entityType: "banner",
        entityId: existing._id,
        deleteMode: "banner",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "BANNER_UPDATE",
      entityType: "banner",
      entityId: id,
      before: { title: existing.title, isActive: existing.isActive },
      after: { title: updated.title, isActive: updated.isActive },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("banners");
    return updated;
  },

  async deleteBanner(id: string, ctx: AdminContext): Promise<void> {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid banner ID", "INVALID_ID");
    }

    const existing = await bannerDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Banner not found", "NOT_FOUND");
    }

    const publicId = existing.image?.publicId?.trim();
    const deleted = await bannerDao.deleteById(id);
    if (!deleted) {
      throw new AppError(404, "Banner not found", "NOT_FOUND");
    }

    if (publicId) {
      await cleanupReplacedImage({
        publicId,
        entityType: "banner",
        entityId: existing._id,
        deleteMode: "banner",
      });
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "BANNER_DELETE",
      entityType: "banner",
      entityId: id,
      before: {
        title: existing.title,
        placement: existing.placement,
        publicId: publicId ?? "",
      },
      after: null,
      ip: ctx.ip,
    });
    emitStorefrontInvalidation("banners");
  },

  async getAnnouncement(): Promise<{ announcementText: string }> {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      return { announcementText: "" };
    }
    const doc = await db
      .collection<{ announcementText?: string }>("settings")
      .findOne({});
    return { announcementText: doc?.announcementText ?? "" };
  },

  async updateAnnouncement(body: AnnouncementUpdateBody, ctx: AdminContext) {
    const db = mongoose.connection.db;
    if (!db || mongoose.connection.readyState !== 1) {
      throw new AppError(503, "Database not connected", "DB_UNAVAILABLE");
    }

    const prev = await this.getAnnouncement();
    await db
      .collection("settings")
      .updateOne(
        {},
        { $set: { announcementText: body.announcementText, updatedAt: new Date() } },
        { upsert: true }
      );

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "ANNOUNCEMENT_UPDATE",
      entityType: "settings",
      entityId: "announcementText",
      before: { announcementText: prev.announcementText },
      after: { announcementText: body.announcementText },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("settings");
    return { announcementText: body.announcementText };
  },
};
