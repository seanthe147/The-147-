import { fetch } from "expo/fetch";
import { Platform } from "react-native";
import * as Updates from "expo-updates";
import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { assertTrialIdentity, resolveApiRoute, resolveKioskMode, trialApiBase, validateApiBase } from "./api-target";

const MODE = resolveKioskMode(process.env.EXPO_PUBLIC_KIOSK_MODE, Platform.OS === "android" ? Updates.channel : null);
export const IS_TRIAL = MODE === "trial";

export function getApiUrl(): string {
  const apiBase = IS_TRIAL
    ? trialApiBase(
        process.env.EXPO_PUBLIC_API_BASE_URL,
        Platform.OS === "web" && typeof window !== "undefined" ? window.location.origin : undefined
      )
    : Platform.OS === "web" && typeof window !== "undefined"
      ? window.location.origin
      : process.env.EXPO_PUBLIC_API_BASE_URL;

  if (!apiBase) {
    throw new Error("EXPO_PUBLIC_API_BASE_URL is not set");
  }

  return validateApiBase(apiBase, MODE);
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(`${res.status}: ${data?.message || res.statusText}`);
  }
}

export async function apiRequest(
  method: string,
  route: string,
  data?: unknown
): Promise<Response> {
  const res = await kioskFetch(method, route, data);
  await throwIfResNotOk(res);
  return res;
}

const QUERY_TIMEOUT_MS = 25_000;

function checkTrialHeader(res: Response) {
  if (IS_TRIAL && res.headers.get("X-Kiosk-Trial") !== "simulation-only") {
    throw new Error("Unexpected server response. Trial API fallback is disabled.");
  }
}

// All kiosk writes, including checkout and prize redemption, use this path.
// A trial write verifies server identity before sending customer-entered data.
export async function kioskFetch(method: string, route: string, data?: unknown): Promise<Response> {
  const base = getApiUrl();
  const url = resolveApiRoute(base, route, MODE);
  if (IS_TRIAL && method.toUpperCase() !== "GET") {
    const health = await fetchWithTimeout(resolveApiRoute(base, "/api/healthz", MODE), { redirect: "error" }, 5000);
    checkTrialHeader(health);
    if (!health.ok) throw new Error("Trial server is not available. Request blocked.");
    assertTrialIdentity(await health.json());
  }
  const res = await fetchWithTimeout(url, {
    method,
    redirect: "error",
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  }, QUERY_TIMEOUT_MS);
  checkTrialHeader(res);
  return res;
}

async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal } as any);
  } catch (err: any) {
    if (err?.name === "AbortError" || /aborted/i.test(err?.message || "")) {
      throw new Error("Request timed out. Please check your connection.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Short, bounded API reachability probe through the same routing/identity guard. Never throws. */
export async function checkApiHealth(timeoutMs = 4000): Promise<boolean> {
  try {
    const base = getApiUrl();
    const res = await fetchWithTimeout(resolveApiRoute(base, "/api/healthz", MODE), { redirect: "error", cache: "no-store" } as RequestInit, timeoutMs);
    checkTrialHeader(res);
    if (!res.ok) return false;
    if (IS_TRIAL) assertTrialIdentity(await res.json());
    return true;
  } catch {
    return false;
  }
}

/** Stable identity for persisted kiosk state: mode plus configured API base. */
export function kioskStorageScope(): string {
  let base = "unconfigured";
  try { base = getApiUrl(); } catch {}
  return `${IS_TRIAL ? "trial" : "live"}:${base}`;
}

type UnauthorizedBehavior = "returnNull" | "throw";

export function getQueryFn<T>({ on401 }: { on401: UnauthorizedBehavior }): QueryFunction<T> {
  return async ({ queryKey }) => {
    const res = await kioskFetch("GET", queryKey.join("/"));

    if (on401 === "returnNull" && res.status === 401) return null as unknown as T;

    await throwIfResNotOk(res);
    return res.json();
  };
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: 2 * 60 * 1000,
      gcTime: 10 * 60 * 1000,
      retry: 2,
      retryDelay: 1000,
    },
    mutations: {
      retry: false,
    },
  },
});
