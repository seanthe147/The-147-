import type { QueryClient } from "@tanstack/react-query";

export const KIOSK_MENU_QUERY_KEY = ["/api/menu"] as const;
export const KIOSK_MENU_STALE_TIME = 5_000;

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
