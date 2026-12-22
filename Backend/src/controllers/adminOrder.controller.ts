import type { NextFunction, Request, Response } from "express";
import { orderService } from "../services/order.service";
import { returnExchangeService } from "../services/returnExchange.service";
import {
  shiprocketService,
  type ShiprocketWebhookPayload,
} from "../services/shiprocket.service";
import type {
  CodCollectBody,
  OrderListQuery,
  OrderNotesUpdateBody,
  OrderRefundBody,
  OrderStatusUpdateBody,
  OrderTrackingUpdateBody,
} from "../validators/order.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminOrderController = {
  async listOrders(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const query = res.locals.validatedQuery as OrderListQuery;
      const result = await orderService.listOrders(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async exportCsv(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const query = res.locals.validatedQuery as OrderListQuery;
      const csv = await orderService.exportOrdersCsv(query);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="ishani-orders-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.status(200).send(csv);
    } catch (error) {
      next(error);
    }
  },

  async getOrder(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const order = await orderService.getOrderById(String(req.params.id));
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async updateStatus(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const order = await orderService.updateStatus(
        String(req.params.id),
        req.body as OrderStatusUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async updateTracking(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const order = await orderService.updateTracking(
        String(req.params.id),
        req.body as OrderTrackingUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async updateNotes(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const order = await orderService.updateNotes(
        String(req.params.id),
        req.body as OrderNotesUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async recordRefund(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await orderService.recordRefund(
        String(req.params.id),
        req.body as OrderRefundBody,
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async collectCodPayment(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const order = await orderService.collectCodPayment(
        String(req.params.id),
        req.body as CodCollectBody,
        getAdminContext(req)
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },

  async listShipments(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const q = (res.locals.validatedQuery ?? req.query) as {
        page?: number;
        limit?: number;
        status?: string;
        courier?: string;
        awb?: string;
        orderNumber?: string;
        bucket?: "all" | "delayed" | "failed" | "rto";
        from?: string;
        to?: string;
      };
      const bucketRaw = String(q.bucket ?? "all");
      const bucket =
        bucketRaw === "delayed" || bucketRaw === "failed" || bucketRaw === "rto"
          ? bucketRaw
          : "all";
      const result = await shiprocketService.listAdminShipments({
        page: q.page ? Number(q.page) : 1,
        limit: q.limit ? Number(q.limit) : 20,
        status: q.status ? String(q.status) : undefined,
        courier: q.courier ? String(q.courier) : undefined,
        awb: q.awb ? String(q.awb) : undefined,
        orderNumber: q.orderNumber ? String(q.orderNumber) : undefined,
        bucket,
        from: q.from ? String(q.from) : undefined,
        to: q.to ? String(q.to) : undefined,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async createShiprocketShipment(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.createShipmentForOrder(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async syncShiprocketTracking(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.syncOrderTracking(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async reconcileShiprocketShipment(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.reconcileOrderShipment(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async assignShiprocketAwb(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const courierIdRaw = (req.body as { courierId?: unknown } | undefined)?.courierId;
      const courierId =
        typeof courierIdRaw === "number" && Number.isFinite(courierIdRaw)
          ? courierIdRaw
          : undefined;
      const result = await shiprocketService.assignAwbForOrder(
        String(req.params.id),
        getAdminContext(req),
        { courierId }
      );
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async generateShiprocketLabel(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.generateLabelForOrder(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async generateShiprocketManifest(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.generateManifestForOrder(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async cancelShiprocketShipment(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const result = await shiprocketService.cancelShipmentForOrder(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async checkShiprocketServiceability(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const deliveryPostcode = String(req.query.pincode ?? "");
      const pickupPostcode = req.query.pickupPincode
        ? String(req.query.pickupPincode)
        : undefined;
      const cod = String(req.query.cod ?? "0") === "1" || String(req.query.cod ?? "") === "true";
      const weightKg = req.query.weight ? Number(req.query.weight) : undefined;
      const result = await shiprocketService.checkPincodeServiceability({
        deliveryPostcode,
        pickupPostcode,
        cod,
        weightKg: Number.isFinite(weightKg) && (weightKg ?? 0) > 0 ? weightKg : undefined,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async handleShiprocketWebhook(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const token = String(req.headers["x-api-key"] ?? "");
      const payload = (req.body ?? {}) as ShiprocketWebhookPayload;
      const result = await shiprocketService.handleWebhook(token, payload);
      if (!result.matched) {
        const returnSync = await returnExchangeService.handleShiprocketWebhook(payload);
        res.status(200).json({ ok: true, ...result, returnExchange: returnSync });
        return;
      }
      res.status(200).json({ ok: true, ...result });
    } catch (error) {
      next(error);
    }
  },
};
