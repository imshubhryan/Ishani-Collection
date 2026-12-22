export interface WishlistApi {
  listWishlist: () => Promise<string[]>;
  addWishlist: (productId: string) => Promise<void>;
  removeWishlist: (productId: string) => Promise<void>;
}

export interface WishlistStorage {
  getGuestIds: () => string[];
  clearGuestIds: () => void;
}

export interface WishlistSessionState {
  sessionGen: number;
  activeUserId: string | null;
  pendingProductIds: Set<string>;
}

export function createWishlistSessionState(): WishlistSessionState {
  return {
    sessionGen: 0,
    activeUserId: null,
    pendingProductIds: new Set<string>(),
  };
}

export function advanceWishlistSession(
  state: WishlistSessionState,
  nextUserId: string | null
): number {
  state.sessionGen += 1;
  state.activeUserId = nextUserId;
  state.pendingProductIds.clear();
  return state.sessionGen;
}

export function isSameWishlistSession(
  state: WishlistSessionState,
  capturedGen: number,
  capturedUserId: string | null
): boolean {
  return state.sessionGen === capturedGen && state.activeUserId === capturedUserId;
}

export async function hydrateAuthenticatedWishlist(
  state: WishlistSessionState,
  userId: string,
  api: WishlistApi,
  storage: WishlistStorage,
  applyIds: (ids: string[]) => void
): Promise<boolean> {
  const capturedGen = state.sessionGen;
  const guestIds = storage.getGuestIds();
  const serverIds = await api.listWishlist();

  if (!isSameWishlistSession(state, capturedGen, userId)) {
    return false;
  }

  const toMerge = guestIds.filter((id) => !serverIds.includes(id));
  let finalIds = serverIds;

  if (toMerge.length > 0) {
    await Promise.allSettled(toMerge.map((id) => api.addWishlist(id)));
    if (!isSameWishlistSession(state, capturedGen, userId)) {
      return false;
    }
    finalIds = await api.listWishlist();
    if (!isSameWishlistSession(state, capturedGen, userId)) {
      return false;
    }
  }

  storage.clearGuestIds();
  applyIds(finalIds);
  return true;
}

export async function executeWishlistRemove(options: {
  state: WishlistSessionState;
  productId: string;
  wasSaved: boolean;
  apiRemove: (productId: string) => Promise<void>;
  optimisticRemove: () => void;
  rollback: () => void;
  onError: (err: unknown) => void;
}): Promise<boolean> {
  const {
    state,
    productId,
    wasSaved,
    apiRemove,
    optimisticRemove,
    rollback,
    onError,
  } = options;

  if (state.pendingProductIds.has(productId)) {
    return false;
  }

  const capturedGen = state.sessionGen;
  const capturedUserId = state.activeUserId;
  optimisticRemove();

  if (!capturedUserId || !wasSaved) {
    return true;
  }

  state.pendingProductIds.add(productId);
  try {
    await apiRemove(productId);
    return isSameWishlistSession(state, capturedGen, capturedUserId);
  } catch (err) {
    if (isSameWishlistSession(state, capturedGen, capturedUserId)) {
      rollback();
      onError(err);
    }
    return false;
  } finally {
    if (state.sessionGen === capturedGen) {
      state.pendingProductIds.delete(productId);
    }
  }
}
