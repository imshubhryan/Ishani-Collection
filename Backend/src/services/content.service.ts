import mongoose from "mongoose";
import { contentPageDao } from "../dao/contentPage.dao";
import { faqDao } from "../dao/faq.dao";
import { emitStorefrontInvalidation } from "../realtime/socket";
import type { IContentSection } from "../models/contentPage.model";
import type { FaqCategory } from "../models/faq.model";
import { AppError } from "../types/common";
import { sanitizeContentBody } from "../utils/sanitizeContent";
import type {
  ContentPageCreateBody,
  ContentPageUpdateBody,
  FaqCreateBody,
  FaqReorderBody,
  FaqUpdateBody,
} from "../validators/phase5.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";

const DEFAULT_CONTENT_PAGES = [
  { slug: "about", title: "Our Loom Story — About Ishani Collection", displayOrder: 1 },
  { slug: "contact", title: "Contact Atelier", displayOrder: 2 },
  { slug: "faqs", title: "FAQs & Cut Guide", displayOrder: 3 },
  { slug: "shipping-policy", title: "Shipping & Dispatch Policy", displayOrder: 4 },
  { slug: "return-exchange-policy", title: "Returns & Exchanges Policy", displayOrder: 5 },
  { slug: "privacy-policy", title: "Privacy Policy", displayOrder: 6 },
  { slug: "terms", title: "Terms of Service", displayOrder: 7 },
] as const;

const sanitizeSections = (
  sections: ContentPageCreateBody["sections"] | undefined
): IContentSection[] => {
  if (!Array.isArray(sections)) return [];
  return sections
    .map((sec, idx) => ({
      id: sec.id.trim(),
      type: sec.type,
      heading: sec.heading ? sanitizeContentBody(sec.heading) : "",
      body: sec.body ? sanitizeContentBody(sec.body) : "",
      image: sec.image
        ? {
            url: sec.image.url.trim(),
            publicId: (sec.image.publicId ?? "").trim(),
            alt: sec.image.alt ? sanitizeContentBody(sec.image.alt) : "",
          }
        : null,
      items: Array.isArray(sec.items)
        ? sec.items.map((item) => sanitizeContentBody(item)).filter(Boolean)
        : [],
      order: typeof sec.order === "number" ? sec.order : idx,
    }))
    .sort((a, b) => a.order - b.order);
};

export const contentService = {
  async listContentPages() {
    const existing = await contentPageDao.findAll();
    const existingSlugs = new Set(existing.map((p) => p.slug));
    const missing = DEFAULT_CONTENT_PAGES.filter((d) => !existingSlugs.has(d.slug));
    if (missing.length > 0) {
      await Promise.all(
        missing.map((d) =>
          contentPageDao.create({
            slug: d.slug,
            title: d.title,
            metaTitle: "",
            metaDescription: "",
            body: "",
            sections: [],
            displayOrder: d.displayOrder,
            isPublished: false,
            publishedAt: null,
          })
        )
      );
      return contentPageDao.findAll();
    }
    return existing;
  },

  async getContentPageById(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid content page ID", "INVALID_ID");
    }
    const page = await contentPageDao.findById(id);
    if (!page) {
      throw new AppError(404, "Content page not found", "NOT_FOUND");
    }
    return page;
  },

  async createContentPage(body: ContentPageCreateBody, ctx: AdminContext) {
    const existing = await contentPageDao.findBySlug(body.slug);
    if (existing) {
      throw new AppError(409, "A content page with this slug already exists", "SLUG_EXISTS");
    }

    const adminObjId = mongoose.isValidObjectId(ctx.adminId)
      ? new mongoose.Types.ObjectId(ctx.adminId)
      : null;

    const created = await contentPageDao.create({
      slug: body.slug,
      title: body.title,
      metaTitle: body.metaTitle ? sanitizeContentBody(body.metaTitle) : "",
      metaDescription: body.metaDescription ? sanitizeContentBody(body.metaDescription) : "",
      body: sanitizeContentBody(body.body ?? ""),
      sections: sanitizeSections(body.sections),
      displayOrder: body.displayOrder ?? 0,
      isPublished: body.isPublished,
      publishedAt: body.isPublished ? new Date() : null,
      createdBy: adminObjId,
      updatedBy: adminObjId,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CONTENT_PAGE_CREATE",
      entityType: "content",
      entityId: created._id.toString(),
      before: null,
      after: { slug: created.slug, title: created.title, isPublished: created.isPublished },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return created;
  },

  async updateContentPage(id: string, body: ContentPageUpdateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid content page ID", "INVALID_ID");
    }

    const existing = await contentPageDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Content page not found", "NOT_FOUND");
    }

    const adminObjId = mongoose.isValidObjectId(ctx.adminId)
      ? new mongoose.Types.ObjectId(ctx.adminId)
      : null;

    const update: Record<string, unknown> = {
      updatedBy: adminObjId,
    };
    if (body.title !== undefined) update.title = body.title;
    if (body.metaTitle !== undefined) update.metaTitle = sanitizeContentBody(body.metaTitle);
    if (body.metaDescription !== undefined) {
      update.metaDescription = sanitizeContentBody(body.metaDescription);
    }
    if (body.body !== undefined) update.body = sanitizeContentBody(body.body);
    if (body.sections !== undefined) update.sections = sanitizeSections(body.sections);
    if (body.displayOrder !== undefined) update.displayOrder = body.displayOrder;
    if (body.isPublished !== undefined) {
      update.isPublished = body.isPublished;
      if (body.isPublished && !existing.publishedAt) {
        update.publishedAt = new Date();
      } else if (!body.isPublished) {
        update.publishedAt = null;
      }
    }

    const updated = await contentPageDao.updateById(id, update);
    if (!updated) {
      throw new AppError(404, "Content page not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CONTENT_PAGE_UPDATE",
      entityType: "content",
      entityId: updated._id.toString(),
      before: { title: existing.title, isPublished: existing.isPublished },
      after: { title: updated.title, isPublished: updated.isPublished },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return updated;
  },

  async updateContentPageStatus(id: string, isPublished: boolean, ctx: AdminContext) {
    return this.updateContentPage(id, { isPublished }, ctx);
  },

  async deleteContentPage(id: string, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid content page ID", "INVALID_ID");
    }
    const existing = await contentPageDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Content page not found", "NOT_FOUND");
    }
    await contentPageDao.deleteById(id);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CONTENT_PAGE_DELETE",
      entityType: "content",
      entityId: id,
      before: { slug: existing.slug, title: existing.title },
      after: null,
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return { deleted: true };
  },

  async listFaqs() {
    return faqDao.findAll();
  },

  async createFaq(body: FaqCreateBody, ctx: AdminContext) {
    const created = await faqDao.create({
      question: body.question,
      answer: sanitizeContentBody(body.answer),
      category: body.category,
      order: body.order,
      isActive: body.isActive,
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "FAQ_CREATE",
      entityType: "content",
      entityId: created._id.toString(),
      before: null,
      after: {
        question: created.question,
        category: created.category,
        order: created.order,
        isActive: created.isActive,
      },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return created;
  },

  async updateFaq(id: string, body: FaqUpdateBody, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid FAQ ID", "INVALID_ID");
    }

    const existing = await faqDao.findById(id);
    if (!existing) {
      throw new AppError(404, "FAQ not found", "NOT_FOUND");
    }

    const update: Partial<{
      question: string;
      answer: string;
      category: FaqCategory;
      order: number;
      isActive: boolean;
    }> = {};
    if (body.question !== undefined) update.question = body.question;
    if (body.answer !== undefined) update.answer = sanitizeContentBody(body.answer);
    if (body.category !== undefined) update.category = body.category;
    if (body.order !== undefined) update.order = body.order;
    if (body.isActive !== undefined) update.isActive = body.isActive;

    const updated = await faqDao.updateById(id, update);
    if (!updated) {
      throw new AppError(404, "FAQ not found", "NOT_FOUND");
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "FAQ_UPDATE",
      entityType: "content",
      entityId: updated._id.toString(),
      before: {
        question: existing.question,
        category: existing.category,
        order: existing.order,
        isActive: existing.isActive,
      },
      after: {
        question: updated.question,
        category: updated.category,
        order: updated.order,
        isActive: updated.isActive,
      },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return updated;
  },

  async deleteFaq(id: string, ctx: AdminContext) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid FAQ ID", "INVALID_ID");
    }
    const existing = await faqDao.findById(id);
    if (!existing) {
      throw new AppError(404, "FAQ not found", "NOT_FOUND");
    }
    await faqDao.deleteById(id);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "FAQ_DELETE",
      entityType: "content",
      entityId: id,
      before: { question: existing.question },
      after: null,
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return { deleted: true };
  },

  async reorderFaqs(body: FaqReorderBody, ctx: AdminContext) {
    for (const item of body.items) {
      if (!mongoose.isValidObjectId(item.id)) {
        throw new AppError(400, "Invalid FAQ ID in reorder payload", "INVALID_ID");
      }
    }
    await faqDao.reorder(body.items);

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "FAQ_REORDER",
      entityType: "content",
      entityId: "bulk",
      before: null,
      after: { count: body.items.length },
      ip: ctx.ip,
    });

    emitStorefrontInvalidation("cms");
    return faqDao.findAll();
  },

  async getPublicContentPages() {
    return contentPageDao.findAllPublished();
  },

  async getPublicContentPageBySlug(slug: string) {
    const page = await contentPageDao.findPublishedBySlug(slug);
    if (!page) {
      throw new AppError(404, "Content page not found", "NOT_FOUND");
    }
    return {
      slug: page.slug,
      title: page.title,
      metaTitle: page.metaTitle || "",
      metaDescription: page.metaDescription || "",
      body: sanitizeContentBody(page.body || ""),
      sections: Array.isArray(page.sections)
        ? [...page.sections]
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .map((sec) => ({
              id: sec.id,
              type: sec.type,
              heading: sec.heading ? sanitizeContentBody(sec.heading) : "",
              body: sec.body ? sanitizeContentBody(sec.body) : "",
              image: sec.image ?? null,
              items: Array.isArray(sec.items)
                ? sec.items.map((item) => sanitizeContentBody(item))
                : [],
              order: sec.order ?? 0,
            }))
        : [],
      publishedAt: page.publishedAt ?? null,
      updatedAt: page.updatedAt,
    };
  },

  async getPublicFaqs() {
    const items = await faqDao.findActive();
    return items.map((item) => ({
      question: item.question,
      answer: sanitizeContentBody(item.answer),
      category: item.category || "Ordering & Shopping",
      order: item.order,
    }));
  },
};
