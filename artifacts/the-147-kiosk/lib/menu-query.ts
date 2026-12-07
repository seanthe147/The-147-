import type { QueryClient } from "@tanstack/react-query";
import type { MenuCategory, MenuItem } from "../types/menu";

export const KIOSK_MENU_QUERY_KEY = ["/api/menu"] as const;
export const KIOSK_MENU_STALE_TIME = 5_000;
export const KIOSK_PHOTO_PRELOAD_LIMIT = 8;
export const KIOSK_PHOTO_PRELOAD_CONCURRENCY = 2;

/** Preserve first-seen product order and display the cheapest size's card. */
export function groupByParentId(items: MenuItem[]): MenuItem[] {
  const map = new Map<string, MenuItem[]>();
  const order: string[] = [];
  for (const item of items) {
    if (!map.has(item.id)) {
      map.set(item.id, []);
      order.push(item.id);
    }
    map.get(item.id)!.push(item);
  }
  return order.map((id) => {
    const group = map.get(id)!;
    if (group.length === 1) return group[0];
    const sorted = [...group].sort((a, b) => a.price - b.price);
    return { ...sorted[0], price: sorted[0].price, variants: sorted, is18Plus: sorted.some(variant => variant.is18Plus) };
  });
}

/**
 * Start the existing guarded, read-only query while the welcome screen loads.
 * React Query shares the cache/in-flight request with MenuScreen. Failure leaves
 * its normal loading/error/retry behaviour intact; no empty fallback is cached.
 */
export function preloadKioskMenu(client: QueryClient): Promise<void> {
  return client.prefetchQuery({
    queryKey: KIOSK_MENU_QUERY_KEY,
    staleTime: KIOSK_MENU_STALE_TIME,
    retry: false,
  });
}

/** Match the menu's category/hidden-item/variation ordering, not the whole catalogue. */
export function initialMenuPhotoUrls(categories: MenuCategory[] | undefined): string[] {
  const visibleCategories = (categories ?? []).flatMap(category =>
    category.kioskHidden ? [] : [category, ...(category.subcategories ?? [])],
  );
  const first = visibleCategories.find(category =>
    !category.kioskHidden && category.items.some(item => !item.kioskHidden),
  );
  if (!first) return [];

  const images = new Set<string>();
  const products = groupByParentId(first.items.filter(item => !item.kioskHidden))
    .slice(0, KIOSK_PHOTO_PRELOAD_LIMIT);
  for (const item of products) {
    if (item.imageUrl) {
      try {
        const url = new URL(item.imageUrl);
        if (url.protocol === "https:" && !url.username && !url.password) {
          images.add(item.imageUrl);
        }
      } catch {
        // Optional cache warming must not make an invalid photo block ordering.
      }
    }
  }
  return [...images];
}

/**
 * Warm Android's existing native image cache before entering the menu.
 * The caller supplies Image.prefetch: no new native module, image proxy, stock
 * caching or checkout work. Stop scheduling on root unmount; failures do not
 * prevent the normal image component from trying when it becomes visible.
 */
export async function preloadKioskPhotos(
  client: QueryClient,
  prefetchImage: (url: string) => Promise<boolean>,
  isActive: () => boolean,
): Promise<void> {
  await preloadKioskMenu(client);
  if (!isActive() || client.getQueryState(KIOSK_MENU_QUERY_KEY)?.status !== "success") return;
  const urls = initialMenuPhotoUrls(client.getQueryData<MenuCategory[]>(KIOSK_MENU_QUERY_KEY));
  let next = 0;
  await Promise.all(Array.from(
    { length: Math.min(KIOSK_PHOTO_PRELOAD_CONCURRENCY, urls.length) },
    async () => {
      while (isActive() && next < urls.length) {
        const url = urls[next++];
        try {
          await prefetchImage(url);
        } catch {
          // A failed speculative photo fetch is not a failed menu or payment.
        }
      }
    },
  ));
}
