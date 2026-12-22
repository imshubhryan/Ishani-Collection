import { customerDao } from "../dao/customer.dao";
import { refreshTokenDao } from "../dao/refreshToken.dao";
import { AppError } from "../types/common";
import type {
  CustomerBlockBody,
  CustomerListQuery,
} from "../validators/phase4.validator";
import { auditLogService } from "./auditLog.service";
import type { AdminContext } from "./catalogue.service";

export const customerService = {
  async listCustomers(query: CustomerListQuery) {
    const { items, total } = await customerDao.findPaginated(
      query.search,
      query.status,
      query.page,
      query.limit
    );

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

  async getCustomerDetail(id: string) {
    const customer = await customerDao.findCustomerById(id);
    if (!customer) {
      throw new AppError(404, "Customer not found", "NOT_FOUND");
    }

    const [orders, totals] = await Promise.all([
      customerDao.findCustomerOrders(id),
      customerDao.getCustomerOrderTotals(id),
    ]);

    return {
      customer: {
        id: customer._id.toString(),
        name: customer.name,
        email: customer.email,
        emailVerified: customer.emailVerified,
        isActive: customer.isActive,
        createdAt: customer.createdAt,
      },
      totalSpentPaise: totals.totalSpentPaise,
      ordersCount: totals.ordersCount,
      orders,
    };
  },

  async setCustomerBlockStatus(
    id: string,
    body: CustomerBlockBody,
    ctx: AdminContext
  ) {
    const existing = await customerDao.findCustomerById(id);
    if (!existing) {
      throw new AppError(404, "Customer not found", "NOT_FOUND");
    }

    const updated = await customerDao.setCustomerActive(id, body.isActive);
    if (!updated) {
      throw new AppError(404, "Customer not found", "NOT_FOUND");
    }

    if (!body.isActive) {
      await refreshTokenDao.revokeAllByUserId(id);
    }

    await auditLogService.record({
      adminId: ctx.adminId,
      action: body.isActive ? "CUSTOMER_UNBLOCK" : "CUSTOMER_BLOCK",
      entityType: "customer",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive: body.isActive, reason: body.reason ?? "" },
      ip: ctx.ip,
    });

    return {
      customer: {
        id: updated._id.toString(),
        name: updated.name,
        email: updated.email,
        emailVerified: updated.emailVerified,
        isActive: updated.isActive,
        createdAt: updated.createdAt,
      },
    };
  },
};
