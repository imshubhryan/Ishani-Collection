import { Router } from "express";
import { returnExchangeController } from "../controllers/returnExchange.controller";
import { requireAuth } from "../middlewares/auth.middleware";
import { generalAuthLimiter } from "../middlewares/rateLimiter";
import { uploadImagesMiddleware } from "../middlewares/upload.middleware";
import { validateBody } from "../middlewares/validate";
import { createReturnExchangeSchema } from "../validators/returnExchange.validator";

const returnExchangeRouter = Router();

returnExchangeRouter.use(requireAuth, generalAuthLimiter);

returnExchangeRouter.get("/eligible-orders", returnExchangeController.listEligibleOrders);
returnExchangeRouter.post(
  "/upload-images",
  uploadImagesMiddleware,
  returnExchangeController.uploadEvidenceImages
);
returnExchangeRouter.get("/requests", returnExchangeController.listCustomerRequests);
returnExchangeRouter.post(
  "/requests",
  validateBody(createReturnExchangeSchema),
  returnExchangeController.createRequest
);
returnExchangeRouter.get("/requests/:id", returnExchangeController.getCustomerRequest);
returnExchangeRouter.post("/requests/:id/cancel", returnExchangeController.cancelCustomerRequest);

export default returnExchangeRouter;
