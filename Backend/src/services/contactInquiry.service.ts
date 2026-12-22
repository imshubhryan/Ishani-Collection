import mongoose from "mongoose";
import { contactInquiryDao } from "../dao/contactInquiry.dao";
import { AppError } from "../types/common";
import { sanitizeContentBody } from "../utils/sanitizeContent";
import type {
  ContactInquiryCreateBody,
  ContactInquiryListQuery,
  ContactInquiryUpdateStatusBody,
} from "../validators/phase5.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";
import { mailerService } from "./mailer.service";
import { notificationService } from "./notification.service";

export const contactInquiryService = {
  async submitInquiry(body: ContactInquiryCreateBody) {
    // Honeypot check against automated spam bots
    if (body.website && body.website.trim().length > 0) {
      throw new AppError(400, "Invalid submission.", "SPAM_DETECTED");
    }

    const inquiry = await contactInquiryDao.create({
      name: sanitizeContentBody(body.name),
      email: body.email.trim().toLowerCase(),
      subject: sanitizeContentBody(body.subject),
      message: sanitizeContentBody(body.message),
    });

    void mailerService
      .sendAdminContactInquiryEmail({
        inquiryId: inquiry._id.toString(),
        name: inquiry.name,
        email: inquiry.email,
        subject: inquiry.subject,
        message: inquiry.message,
      })
      .catch(() => {});

    void mailerService
      .sendContactInquiryAcknowledgementEmail({
        inquiryId: inquiry._id.toString(),
        toEmail: inquiry.email,
        name: inquiry.name,
        subject: inquiry.subject,
      })
      .catch(() => {});

    void notificationService.createAndEmit({
      recipientType: "admin",
      recipientId: null,
      type: "support.inquiry",
      title: `New contact inquiry: ${inquiry.subject}`,
      message: `${inquiry.name} (${inquiry.email}) submitted an inquiry.`,
      entityType: "system",
      entityId: inquiry._id.toString(),
      link: "/admin/content",
      eventId: `contact-inquiry:${inquiry._id.toString()}:admin`,
    });

    return {
      id: inquiry._id.toString(),
      status: inquiry.status,
      createdAt: inquiry.createdAt,
    };
  },

  async listInquiries(query: ContactInquiryListQuery) {
    const { items, total } = await contactInquiryDao.findPaginated({
      page: query.page,
      limit: query.limit,
      status: query.status,
      search: query.search,
    });
    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },

  async getInquiryById(id: string) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid inquiry ID", "INVALID_ID");
    }
    const inquiry = await contactInquiryDao.findById(id);
    if (!inquiry) {
      throw new AppError(404, "Contact inquiry not found", "NOT_FOUND");
    }
    return inquiry;
  },

  async updateInquiryStatus(
    id: string,
    body: ContactInquiryUpdateStatusBody,
    ctx: AdminContext
  ) {
    if (!mongoose.isValidObjectId(id)) {
      throw new AppError(400, "Invalid inquiry ID", "INVALID_ID");
    }
    const existing = await contactInquiryDao.findById(id);
    if (!existing) {
      throw new AppError(404, "Contact inquiry not found", "NOT_FOUND");
    }

    const updated = await contactInquiryDao.updateStatusById(id, {
      status: body.status,
      ...(body.adminNotes !== undefined ? { adminNotes: sanitizeContentBody(body.adminNotes) } : {}),
    });

    await auditLogService.record({
      adminId: ctx.adminId,
      action: "CONTACT_INQUIRY_STATUS",
      entityType: "contact_inquiry",
      entityId: id,
      before: { status: existing.status },
      after: { status: body.status },
      ip: ctx.ip,
    });

    return updated;
  },
};
