import type { NextFunction, Request, Response } from "express";
import { adminDashboardService } from "../services/adminDashboard.service";

export const adminDashboardController = {
  async getDashboard(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const summary = await adminDashboardService.getSummary();
      res.status(200).json(summary);
    } catch (error) {
      next(error);
    }
  },
};
