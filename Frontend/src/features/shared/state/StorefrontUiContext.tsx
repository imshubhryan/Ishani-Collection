import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { useAppSelector } from "../../../app/hooks";
import { accountService } from "../../account/services/account.service";
import { ApiError } from "../api/apiClient";
import {
  getActiveSaleStatus,
  getPublicProducts,
  subscribeSaleCampaignsChanged,
} from "../api/publicProducts.service";
import type {
  CartItem,
  FabricProduct,
} from "../../products/types/product.types";
import { useToast } from "./toastContext";
import {
  StorefrontUiContext,
  type OrderSummary,
} from "./storefrontContext";
import {
  advanceWishlistSession,
  createWishlistSessionState,
  executeWishlistRemove,
  hydrateAuthenticatedWishlist,
  isSameWishlistSession,
} from "./wishlistSession";

const CART_STORAGE_KEY = "ishani_cart_v1";
const WISHLIST_STORAGE_KEY = "ishani_wishlist_v1";
const OBJECT_ID_RE = /^[a-f\d]{24}$/i;

function readStoredCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CartItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        item.product &&
        typeof item.product.id === "string" &&
        OBJECT_ID_RE.test(item.product.id) &&
        typeof item.quantity === "number" &&
        item.quantity > 0
    );
  } catch {
    return [];
  }
}

function readStoredWishlist(): string[] {
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as string[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === "string" && OBJECT_ID_RE.test(id));
  } catch {
    return [];
  }
}

export function StorefrontUiProvider({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  const user = useAppSelector((state) => state.auth.user);
  const { showToast } = useToast();
  const [wishlistIds, setWishlistIds] = useState<string[]>(readStoredWishlist);
  const [cartItems, setCartItems] = useState<CartItem[]>(readStoredCart);
  const [hasActiveSale, setHasActiveSale] = useState<boolean>(false);
  const [lastOrder, setLastOrder] = useState<OrderSummary | null>(null);
  const saleFetchInFlightRef = useRef<Promise<void> | null>(null);
  const lastSaleFetchAtRef = useRef<number>(0);
  const saleExpiryTimerRef = useRef<number | null>(null);
  const prevUserIdRef = useRef<string | null>(null);
  const wishlistSessionRef = useRef(createWishlistSessionState());
  const wishlistIdsRef = useRef<string[]>(wishlistIds);
  wishlistIdsRef.current = wishlistIds;

  useEffect(() => {
    if (user?.id || wishlistSessionRef.current.activeUserId !== null) {
      return;
    }
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // Ignore storage quota errors
    }
  }, [wishlistIds, user?.id]);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!userId) {
      if (prevUserIdRef.current !== null) {
        prevUserIdRef.current = null;
        advanceWishlistSession(wishlistSessionRef.current, null);
        setWishlistIds([]);
        try {
          localStorage.removeItem(WISHLIST_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }

    if (prevUserIdRef.current && prevUserIdRef.current !== userId) {
      setWishlistIds([]);
    }
    prevUserIdRef.current = userId;
    advanceWishlistSession(wishlistSessionRef.current, userId);

    let active = true;
    const syncAuthenticatedWishlist = async (): Promise<void> => {
      try {
        await hydrateAuthenticatedWishlist(
          wishlistSessionRef.current,
          userId,
          {
            listWishlist: async () => {
              const res = await accountService.listWishlist();
              return res.items
                .map((item) => item.productId?._id)
                .filter((id): id is string => Boolean(id));
            },
            addWishlist: async (productId: string) => {
              await accountService.addWishlist(productId);
            },
            removeWishlist: async (productId: string) => {
              await accountService.removeWishlist(productId);
            },
          },
          {
            getGuestIds: readStoredWishlist,
            clearGuestIds: () => {
              try {
                localStorage.removeItem(WISHLIST_STORAGE_KEY);
              } catch {
                // Ignore storage errors
              }
            },
          },
          (finalIds) => {
            if (active) {
              setWishlistIds(finalIds);
            }
          }
        );
      } catch {
        // Keep current in-memory state if session/network temporarily fails
      }
    };

    void syncAuthenticatedWishlist();
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [cartItems]);

  useEffect(() => {
    let active = true;
    if (readStoredCart().length === 0) {
      return () => {
        active = false;
      };
    }
    void getPublicProducts()
      .then((liveProducts) => {
        if (!active || liveProducts.length === 0) return;
        const byId = new Map(liveProducts.map((p) => [p.id, p]));
        setCartItems((prev) =>
          prev
            .map((item): CartItem | null => {
              const fresh = byId.get(item.product.id);
              if (!fresh || fresh.stockQuantity <= 0) {
                return null;
              }
              const matchedVariant = item.product.variantId
                ? fresh.variants?.find((v) => v.id === item.product.variantId)
                : undefined;
              const effectiveStock = matchedVariant?.stockQty ?? fresh.stockQuantity;
              if (effectiveStock <= 0) {
                return null;
              }
              return {
                product: {
                  ...fresh,
                  variantId: matchedVariant?.id ?? item.product.variantId,
                  colorName: matchedVariant?.colourName ?? item.product.colorName,
                  stockQuantity: effectiveStock,
                  imageUrl: matchedVariant?.imageUrls[0] || item.product.imageUrl,
                },
                quantity: Math.max(
                  fresh.minQuantity,
                  Math.min(effectiveStock, item.quantity)
                ),
              };
            })
            .filter((item): item is CartItem => item !== null)
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const toggleWishlist = useCallback(
    (productId: string): boolean => {
      const session = wishlistSessionRef.current;
      if (session.pendingProductIds.has(productId)) {
        return wishlistIdsRef.current.includes(productId);
      }

      const wasSaved = wishlistIdsRef.current.includes(productId);
      const nextSaved = !wasSaved;
      const capturedGen = session.sessionGen;
      const capturedUserId = session.activeUserId;

      setWishlistIds((prev) =>
        nextSaved
          ? prev.includes(productId)
            ? prev
            : [...prev, productId]
          : prev.filter((id) => id !== productId)
      );

      if (capturedUserId) {
        session.pendingProductIds.add(productId);
        const request = nextSaved
          ? accountService.addWishlist(productId)
          : accountService.removeWishlist(productId);

        void request
          .catch((err: unknown) => {
            if (!isSameWishlistSession(session, capturedGen, capturedUserId)) {
              return;
            }
            setWishlistIds((prev) =>
              wasSaved
                ? prev.includes(productId)
                  ? prev
                  : [...prev, productId]
                : prev.filter((id) => id !== productId)
            );
            const message =
              err instanceof ApiError
                ? err.status === 401
                  ? "Your session expired. Please log in again."
                  : err.message
                : "Could not update wishlist. Please try again.";
            showToast(message, "error");
          })
          .finally(() => {
            if (session.sessionGen === capturedGen) {
              session.pendingProductIds.delete(productId);
            }
          });
      }

      return nextSaved;
    },
    [showToast]
  );

  const removeFromWishlist = useCallback(
    async (productId: string): Promise<boolean> => {
      const prevIndex = wishlistIdsRef.current.indexOf(productId);
      const wasSaved = prevIndex !== -1;
      const session = wishlistSessionRef.current;
      const capturedGen = session.sessionGen;
      const capturedUserId = session.activeUserId;

      const removed = await executeWishlistRemove({
        state: session,
        productId,
        wasSaved,
        apiRemove: async (id) => {
          await accountService.removeWishlist(id);
        },
        optimisticRemove: () => {
          setWishlistIds((prev) => prev.filter((id) => id !== productId));
        },
        rollback: () => {
          setWishlistIds((prev) => {
            if (prev.includes(productId)) return prev;
            const next = [...prev];
            next.splice(Math.min(Math.max(prevIndex, 0), next.length), 0, productId);
            return next;
          });
        },
        onError: (err) => {
          const message =
            err instanceof ApiError
              ? err.status === 401
                ? "Your session expired. Please log in again."
                : err.message
              : "Could not remove item from wishlist.";
          showToast(message, "error");
        },
      });

      if (removed) {
        showToast("Removed from wishlist.", "info", {
          actionLabel: "Undo",
          onAction: () => {
            if (!isSameWishlistSession(session, capturedGen, capturedUserId)) return;
            setWishlistIds((prev) => {
              if (prev.includes(productId)) return prev;
              const next = [...prev];
              next.splice(Math.min(Math.max(prevIndex, 0), next.length), 0, productId);
              return next;
            });
            if (capturedUserId) {
              void accountService.addWishlist(productId).catch(() => {
                if (!isSameWishlistSession(session, capturedGen, capturedUserId)) return;
                setWishlistIds((prev) => prev.filter((id) => id !== productId));
                showToast("Could not restore wishlist item.", "error");
              });
            }
          },
        });
      }

      return removed;
    },
    [showToast]
  );

  const clearWishlist = useCallback(() => {
    const prevIds = wishlistIdsRef.current;
    if (prevIds.length === 0) {
      return;
    }

    const session = wishlistSessionRef.current;
    const capturedGen = session.sessionGen;
    const capturedUserId = session.activeUserId;

    setWishlistIds([]);

    if (capturedUserId) {
      void Promise.allSettled(
        prevIds.map((id) => accountService.removeWishlist(id))
      ).then((results) => {
        if (!isSameWishlistSession(session, capturedGen, capturedUserId)) {
          return;
        }
        const failedIds = prevIds.filter(
          (_id, index) => results[index]?.status === "rejected"
        );
        if (failedIds.length > 0) {
          setWishlistIds((prev) =>
            Array.from(new Set([...prev, ...failedIds]))
          );
          showToast("Some wishlist items could not be cleared.", "error");
        }
      });
    }
  }, [showToast]);

  const addToCart = useCallback((product: FabricProduct, quantity: number) => {
    setCartItems((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? {
                ...item,
                quantity: Math.min(product.stockQuantity, item.quantity + quantity),
              }
            : item
        );
      }
      return [...prev, { product, quantity }];
    });
  }, []);

  const updateCartQuantity = useCallback((productId: string, quantity: number) => {
    setCartItems((prev) =>
      prev.map((item) =>
        item.product.id === productId
          ? {
              ...item,
              quantity: Math.max(
                item.product.minQuantity,
                Math.min(item.product.stockQuantity, quantity)
              ),
            }
          : item
      )
    );
  }, []);

  const cartItemsRef = useRef<CartItem[]>(cartItems);
  cartItemsRef.current = cartItems;

  const removeFromCart = useCallback(
    (productId: string) => {
      const prev = cartItemsRef.current;
      const prevIndex = prev.findIndex((item) => item.product.id === productId);
      if (prevIndex === -1) return;
      const removedItem = prev[prevIndex];
      setCartItems((curr) => curr.filter((item) => item.product.id !== productId));
      showToast(`Removed "${removedItem.product.name}" from bag.`, "info", {
        actionLabel: "Undo",
        onAction: () => {
          setCartItems((curr) => {
            if (curr.some((item) => item.product.id === removedItem.product.id)) {
              return curr;
            }
            const next = [...curr];
            next.splice(Math.min(prevIndex, next.length), 0, removedItem);
            return next;
          });
          void revalidateCartPricesRef.current();
        },
      });
    },
    [showToast]
  );

  const clearCart = useCallback(() => {
    const prev = cartItemsRef.current;
    if (prev.length === 0) return;
    setCartItems([]);
    showToast("Shopping bag cleared.", "info", {
      actionLabel: "Undo",
      onAction: () => {
        setCartItems(prev);
        void revalidateCartPricesRef.current();
      },
    });
  }, [showToast]);

  const revalidateCartPricesRef = useRef<() => Promise<boolean>>(async () => false);

  const refreshActiveSale = useCallback(async (force = false): Promise<void> => {
    const now = Date.now();
    if (!force && now - lastSaleFetchAtRef.current < 4000) {
      return;
    }
    if (saleFetchInFlightRef.current) {
      return saleFetchInFlightRef.current;
    }
    const run = (async () => {
      try {
        const res = await getActiveSaleStatus();
        lastSaleFetchAtRef.current = Date.now();
        setHasActiveSale(res.hasActiveSale);

        if (saleExpiryTimerRef.current !== null) {
          window.clearTimeout(saleExpiryTimerRef.current);
          saleExpiryTimerRef.current = null;
        }
        if (res.hasActiveSale && res.campaigns.length > 0) {
          const endTimes = res.campaigns
            .map((c) => (c.endsAt ? Date.parse(c.endsAt) : NaN))
            .filter((t) => Number.isFinite(t) && t > Date.now());
          if (endTimes.length > 0) {
            const earliestEnd = Math.min(...endTimes);
            const delayMs = Math.min(24 * 60 * 60 * 1000, Math.max(1000, earliestEnd - Date.now() + 1000));
            saleExpiryTimerRef.current = window.setTimeout(() => {
              void refreshActiveSale(true);
            }, delayMs);
          }
        }
      } catch {
        // Keep last verified state on transient error and allow immediate retry
        lastSaleFetchAtRef.current = 0;
      } finally {
        saleFetchInFlightRef.current = null;
      }
    })();
    saleFetchInFlightRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    void refreshActiveSale(true);
    const unsubscribe = subscribeSaleCampaignsChanged(() => {
      void refreshActiveSale(true);
    });
    const onFocus = (): void => {
      void refreshActiveSale(false);
    };
    const onVisibility = (): void => {
      if (document.visibilityState === "visible") {
        void refreshActiveSale(false);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      if (saleExpiryTimerRef.current !== null) {
        window.clearTimeout(saleExpiryTimerRef.current);
        saleExpiryTimerRef.current = null;
      }
    };
  }, [refreshActiveSale]);

  const revalidateCartPrices = useCallback(async (): Promise<boolean> => {
    try {
      const liveProducts = await getPublicProducts({ force: true, limit: 100 });
      const byId = new Map(liveProducts.map((p) => [p.id, p]));
      const prevItems = cartItemsRef.current;
      let priceChanged = false;
      for (const item of prevItems) {
        const fresh = byId.get(item.product.id);
        if (!fresh) continue;
        if (
          fresh.priceInr !== item.product.priceInr ||
          fresh.originalPriceInr !== item.product.originalPriceInr ||
          fresh.hasActiveSale !== item.product.hasActiveSale ||
          fresh.saleLabel !== item.product.saleLabel
        ) {
          priceChanged = true;
          break;
        }
      }
      if (priceChanged) {
        setCartItems((prev) =>
          prev.map((item) => {
            const fresh = byId.get(item.product.id);
            if (!fresh) return item;
            if (
              fresh.priceInr !== item.product.priceInr ||
              fresh.originalPriceInr !== item.product.originalPriceInr ||
              fresh.hasActiveSale !== item.product.hasActiveSale ||
              fresh.saleLabel !== item.product.saleLabel
            ) {
              const matchedVariant = item.product.variantId
                ? fresh.variants?.find((v) => v.id === item.product.variantId)
                : undefined;
              return {
                ...item,
                product: {
                  ...fresh,
                  variantId: matchedVariant?.id ?? item.product.variantId,
                  colorName: matchedVariant?.colourName ?? item.product.colorName,
                  stockQuantity: matchedVariant?.stockQty ?? item.product.stockQuantity,
                  imageUrl: matchedVariant?.imageUrls[0] || item.product.imageUrl,
                },
              };
            }
            return item;
          })
        );
      }
      return priceChanged;
    } catch {
      return false;
    }
  }, []);

  revalidateCartPricesRef.current = revalidateCartPrices;

  useEffect(() => {
    const handleReconnected = (): void => {
      void refreshActiveSale(true);
      void revalidateCartPrices();
    };
    window.addEventListener("ishani:reconnected", handleReconnected);
    return () => window.removeEventListener("ishani:reconnected", handleReconnected);
  }, [refreshActiveSale, revalidateCartPrices]);

  return (
    <StorefrontUiContext.Provider
      value={{
        wishlistIds,
        toggleWishlist,
        removeFromWishlist,
        clearWishlist,
        cartItems,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        revalidateCartPrices,
        hasActiveSale,
        refreshActiveSale,
        lastOrder,
        setLastOrder,
      }}
    >
      {children}
    </StorefrontUiContext.Provider>
  );
}
