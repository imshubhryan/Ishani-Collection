import type { NextFunction, Request, Response } from "express";
import { auditLogService } from "../services/auditLog.service";
import type { AuditLogQuery } from "../validators/admin.validator";

export const adminAuditLogController = {
  async listAuditLogs(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const query = res.locals.validatedQuery as AuditLogQuery;
      const result = await auditLogService.list(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
