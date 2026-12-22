import { createContext, useContext } from "react";
import type {
  CartItem,
  FabricProduct,
} from "../../products/types/product.types";

export interface OrderSummary {
  orderId: string;
  placedAt: string;
  recipientName: string;
  addressSummary: string;
  paymentMethod: string;
  items: CartItem[];
  subtotalInr: number;
  shippingInr: number;
  totalInr: number;
}

export interface StorefrontUiContextValue {
  wishlistIds: string[];
  toggleWishlist: (productId: string) => boolean;
  removeFromWishlist: (productId: string) => Promise<boolean>;
  clearWishlist: () => void;
  cartItems: CartItem[];
  addToCart: (product: FabricProduct, quantity: number) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  revalidateCartPrices: () => Promise<boolean>;
  hasActiveSale: boolean;
  refreshActiveSale: (force?: boolean) => Promise<void>;
  lastOrder: OrderSummary | null;
  setLastOrder: (order: OrderSummary | null) => void;
}

export const StorefrontUiContext =
  createContext<StorefrontUiContextValue | null>(null);

export function useStorefrontUi(): StorefrontUiContextValue {
  const ctx = useContext(StorefrontUiContext);
  if (!ctx) {
    throw new Error("useStorefrontUi must be used inside StorefrontUiProvider");
  }
  return ctx;
}
