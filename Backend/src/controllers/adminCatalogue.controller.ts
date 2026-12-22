import type { NextFunction, Request, Response } from "express";
import { catalogueService } from "../services/catalogue.service";
import { cloudinaryService } from "../services/cloudinary.service";
import { AppError } from "../types/common";
import type {
  BulkProductActionBody,
  CategoryBody,
  CategoryUpdateBody,
  CollectionBody,
  CollectionUpdateBody,
  InventoryQuery,
  ProductCreateBody,
  ProductListQuery,
  ProductUpdateBody,
  UpdateThresholdBody,
  UpdateVariantStockBody,
} from "../validators/catalogue.validator";

const getAdminContext = (req: Request) => ({
  adminId: req.user?.id ?? "",
  ip: req.ip || "unknown",
});

export const adminCatalogueController = {
  // Categories
  async listCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await catalogueService.listCategories();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const created = await catalogueService.createCategory(
        req.body as CategoryBody,
        getAdminContext(req)
      );
      res.status(201).json({ category: created });
    } catch (error) {
      next(error);
    }
  },

  async updateCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await catalogueService.updateCategory(
        String(req.params.id),
        req.body as CategoryUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ category: updated });
    } catch (error) {
      next(error);
    }
  },

  async deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await catalogueService.deleteCategory(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ message: "Category deleted." });
    } catch (error) {
      next(error);
    }
  },

  // Collections
  async listCollections(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = await catalogueService.listCollections();
      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },

  async createCollection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const created = await catalogueService.createCollection(
        req.body as CollectionBody,
        getAdminContext(req)
      );
      res.status(201).json({ collection: created });
    } catch (error) {
      next(error);
    }
  },

  async updateCollection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const updated = await catalogueService.updateCollection(
        String(req.params.id),
        req.body as CollectionUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ collection: updated });
    } catch (error) {
      next(error);
    }
  },

  async deleteCollection(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await catalogueService.deleteCollection(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ message: "Collection deleted." });
    } catch (error) {
      next(error);
    }
  },

  // Products
  async listProducts(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as ProductListQuery;
      const result = await catalogueService.listProducts(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async getProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.getProductById(String(req.params.id));
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.createProduct(
        req.body as ProductCreateBody,
        getAdminContext(req)
      );
      res.status(201).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.updateProduct(
        String(req.params.id),
        req.body as ProductUpdateBody,
        getAdminContext(req)
      );
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async toggleVisibility(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = req.body as { isActive?: boolean };
      const product = await catalogueService.setProductVisibility(
        String(req.params.id),
        Boolean(body.isActive),
        getAdminContext(req)
      );
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async archiveProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.archiveProduct(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async deleteProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await catalogueService.deleteProduct(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async restoreProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.restoreProduct(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(200).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async duplicateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const product = await catalogueService.duplicateProduct(
        String(req.params.id),
        getAdminContext(req)
      );
      res.status(201).json({ product });
    } catch (error) {
      next(error);
    }
  },

  async bulkAction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await catalogueService.bulkUpdateProducts(
        req.body as BulkProductActionBody,
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  // Inventory
  async listInventory(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = res.locals.validatedQuery as InventoryQuery;
      const result = await catalogueService.listInventory(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async updateStock(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await catalogueService.updateVariantStock(
        req.body as UpdateVariantStockBody,
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  async updateThreshold(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await catalogueService.updateLowStockThreshold(
        req.body as UpdateThresholdBody,
        getAdminContext(req)
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },

  // Cloudinary Upload
  async uploadImages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        throw new AppError(400, "Please choose at least one image file", "NO_FILES");
      }

      const uploaded = await Promise.all(
        files.map((file) => cloudinaryService.uploadBuffer(file.buffer))
      );

      res.status(201).json({ images: uploaded });
    } catch (error) {
      next(error);
    }
  },
};
