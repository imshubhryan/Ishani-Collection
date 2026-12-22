import type mongoose from "mongoose";
import {
  AuditLog,
  type AuditEntityType,
  type AuditLogDocument,
} from "../models/auditLog.model";

export interface CreateAuditLogInput {
  adminId: string | mongoose.Types.ObjectId;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip: string;
}

export interface AuditLogFilter {
  entityType?: AuditEntityType;
  action?: string;
  search?: string;
  from?: Date;
  to?: Date;
}

export interface PopulatedAuditAdmin {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
}

export interface PopulatedAuditLogRow {
  _id: mongoose.Types.ObjectId;
  adminId: PopulatedAuditAdmin | mongoose.Types.ObjectId | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
  createdAt: Date;
}

export const auditLogDao = {
  create(input: CreateAuditLogInput): Promise<AuditLogDocument> {
    return AuditLog.create({
      adminId: input.adminId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      before: input.before ?? null,
      after: input.after ?? null,
      ip: input.ip,
    });
  },

  async findPaginated(
    filter: AuditLogFilter,
    page: number,
    limit: number
  ): Promise<{ items: PopulatedAuditLogRow[]; total: number }> {
    const query: Record<string, unknown> = {};

    if (filter.entityType) {
      query.entityType = filter.entityType;
    }

    if (filter.action) {
      const escapedAction = filter.action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.action = { $regex: escapedAction, $options: "i" };
    }

    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { action: { $regex: escaped, $options: "i" } },
        { entityId: { $regex: escaped, $options: "i" } },
        { ip: { $regex: escaped, $options: "i" } },
      ];
    }

    if (filter.from || filter.to) {
      const createdRange: Record<string, Date> = {};
      if (filter.from) {
        createdRange.$gte = filter.from;
      }
      if (filter.to) {
        createdRange.$lte = filter.to;
      }
      query.createdAt = createdRange;
    }

    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      AuditLog.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("adminId", "name email")
        .lean<PopulatedAuditLogRow[]>(),
      AuditLog.countDocuments(query),
    ]);

    return { items, total };
  },
};
