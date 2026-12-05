export const TRIAL_API_PATH = "/kiosk-trial/api";

export function resolveKioskMode(bundledMode: string | undefined, nativeChannel?: string | null): string | undefined {
  // Native channel survives an OTA. A misconfigured update must not turn a
  // trial binary into a live kiosk simply by omitting/changing its JS env.
  return nativeChannel === "sunmi-trial" ? "trial" : bundledMode;
}

export function trialApiBase(configuredBase: string | undefined, browserOrigin?: string): string {
  // Validate the configured target even on web: never mask an unsafe build.
  if (!configuredBase) throw new Error("EXPO_PUBLIC_API_BASE_URL is not set");
  const configured = validateApiBase(configuredBase, "trial");
  return browserOrigin
    ? validateApiBase(`${new URL(browserOrigin).origin}${TRIAL_API_PATH}`, "trial")
    : configured;
}

export function validateApiBase(base: string, mode?: string): string {
  if (mode !== undefined && mode !== "" && mode !== "live" && mode !== "trial") {
    throw new Error("Unknown kiosk mode; use live or trial");
  }
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Kiosk API must be an HTTPS address without credentials, query or fragment");
  }
  const path = url.pathname.replace(/\/+$/, "");
  if (mode === "trial" && path !== TRIAL_API_PATH) {
    throw new Error("Trial mode requires the isolated /kiosk-trial/api endpoint. Live API fallback is disabled.");
  }
  if (mode !== "trial" && path.startsWith("/kiosk-trial")) {
    throw new Error("The isolated trial API requires explicit trial mode");
  }
  if (mode !== "trial" && path !== "" && path !== "/api") {
    throw new Error("Live kiosk API must use the server origin or /api");
  }
  return `${url.origin}${path || "/api"}`;
}

export function resolveApiRoute(base: string, route: string, mode?: string): string {
  if (!/^\/api\/[a-zA-Z0-9/_-]+$/.test(route) || route.includes("//")) {
    throw new Error("Kiosk requests must use a local /api/ route");
  }
  const validated = validateApiBase(base, mode);
  return `${validated}/${route.slice("/api/".length)}`;
}

export function assertTrialIdentity(value: unknown): void {
  if (!value || typeof value !== "object" ||
      !("mode" in value) || value.mode !== "kiosk-trial" ||
      !("simulated" in value) || value.simulated !== true ||
      !("livePayments" in value) || value.livePayments !== false) {
    throw new Error("Server is not the isolated kiosk simulation. Request blocked.");
  }
}
