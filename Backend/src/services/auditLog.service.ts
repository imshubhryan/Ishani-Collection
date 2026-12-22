import {
  auditLogDao,
  type AuditLogFilter,
  type CreateAuditLogInput,
  type PopulatedAuditLogRow,
} from "../dao/auditLog.dao";
import type { AuditEntityType } from "../models/auditLog.model";

export interface AuditLogQueryInput {
  page: number;
  limit: number;
  entityType?: AuditEntityType;
  action?: string;
  search?: string;
  from?: string;
  to?: string;
}

export interface AuditLogListItem {
  id: string;
  admin: {
    id: string;
    name: string;
    email: string;
  } | null;
  action: string;
  entityType: AuditEntityType;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string;
  createdAt: Date;
}

export interface PaginatedAuditLogs {
  items: AuditLogListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const mapAuditRow = (row: PopulatedAuditLogRow): AuditLogListItem => {
  const adminRef = row.adminId;
  const admin =
    adminRef &&
    typeof adminRef === "object" &&
    "email" in adminRef &&
    "name" in adminRef
      ? {
          id: adminRef._id.toString(),
          name: adminRef.name,
          email: adminRef.email,
        }
      : null;

  return {
    id: row._id.toString(),
    admin,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before ?? null,
    after: row.after ?? null,
    ip: row.ip,
    createdAt: row.createdAt,
  };
};

export const auditLogService = {
  async record(input: CreateAuditLogInput): Promise<void> {
    await auditLogDao.create(input);
  },

  async list(query: AuditLogQueryInput): Promise<PaginatedAuditLogs> {
    const filter: AuditLogFilter = {};

    if (query.entityType) {
      filter.entityType = query.entityType;
    }
    if (query.action) {
      filter.action = query.action;
    }
    if (query.search) {
      filter.search = query.search;
    }
    if (query.from) {
      filter.from = new Date(`${query.from}T00:00:00.000Z`);
    }
    if (query.to) {
      filter.to = new Date(`${query.to}T23:59:59.999Z`);
    }

    const { items, total } = await auditLogDao.findPaginated(
      filter,
      query.page,
      query.limit
    );

    return {
      items: items.map(mapAuditRow),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  },
};
