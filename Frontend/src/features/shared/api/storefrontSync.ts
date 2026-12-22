export type StorefrontSyncScope =
  | "products"
  | "categories"
  | "collections"
  | "banners"
  | "cms"
  | "settings"
  | "sales";

export const ALL_STOREFRONT_SYNC_SCOPES: StorefrontSyncScope[] = [
  "products",
  "categories",
  "collections",
  "banners",
  "cms",
  "settings",
  "sales",
];

const COALESCE_DELAY_MS = 150;

interface SubscriberEntry {
  scopes: Set<StorefrontSyncScope>;
  listener: () => void;
  timer: ReturnType<typeof setTimeout> | null;
}

const subscribers = new Set<SubscriberEntry>();
const cacheInvalidators = new Map<StorefrontSyncScope, Set<() => void>>();

/**
 * Registers a cache-clearing callback for a specific storefront scope.
 */
export function registerStorefrontCacheInvalidator(
  scope: StorefrontSyncScope,
  invalidator: () => void
): () => void {
  let set = cacheInvalidators.get(scope);
  if (!set) {
    set = new Set();
    cacheInvalidators.set(scope, set);
  }
  set.add(invalidator);
  return () => {
    set?.delete(invalidator);
  };
}

/**
 * Invalidates only the caches for `scopes` and notifies matching subscribers
 * with a 150ms coalesce window to prevent event storms and duplicate refetches.
 */
export function emitStorefrontSyncInvalidation(
  input: StorefrontSyncScope | StorefrontSyncScope[],
  options?: { immediate?: boolean }
): void {
  const scopes = Array.isArray(input) ? input : [input];
  for (const scope of scopes) {
    const invalidators = cacheInvalidators.get(scope);
    if (invalidators) {
      for (const inv of invalidators) {
        inv();
      }
    }
  }

  for (const entry of subscribers) {
    const matches = scopes.some((s) => entry.scopes.has(s));
    if (!matches) continue;

    if (options?.immediate) {
      if (entry.timer) {
        clearTimeout(entry.timer);
        entry.timer = null;
      }
      entry.listener();
      continue;
    }

    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    entry.timer = setTimeout(() => {
      entry.timer = null;
      entry.listener();
    }, COALESCE_DELAY_MS);
  }
}

/**
 * Subscribes a storefront component/hook to selective invalidation events.
 * Receives coalesced notifications when any of `scopes` is invalidated.
 */
export function subscribeStorefrontSync(
  scopes: StorefrontSyncScope[],
  listener: () => void
): () => void {
  const entry: SubscriberEntry = {
    scopes: new Set(scopes),
    listener,
    timer: null,
  };
  subscribers.add(entry);

  return () => {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    subscribers.delete(entry);
  };
}

export function resetStorefrontSyncForTests(): void {
  for (const entry of subscribers) {
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  }
  subscribers.clear();
}
