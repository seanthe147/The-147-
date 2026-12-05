import { trialApiBase, resolveKioskMode } from "./api-target.ts";

test("native trial channel cannot become live through an OTA environment change", () => {
  for (const bundledMode of ["trial", "live", "", undefined]) {
    const mode = resolveKioskMode(bundledMode, "sunmi-trial");
    assert.equal(mode, "trial");
    assert.throws(() => validateApiBase("https://example.test/api", mode));
    assert.equal(validateApiBase("https://example.test/kiosk-trial/api", mode), "https://example.test/kiosk-trial/api");
  }
  assert.equal(resolveKioskMode("live", "sunmi-live"), "live");
  assert.equal(resolveKioskMode("trial", null), "trial"); // Web/Expo Go.
  assert.equal(resolveKioskMode(undefined, null), undefined);
});

test("browser trial stays on its own origin while native keeps the configured target", () => {
  const configured = "https://dev.example.test/kiosk-trial/api";
  assert.equal(trialApiBase(configured, "https://expo.example.test"), "https://expo.example.test/kiosk-trial/api");
  assert.equal(trialApiBase(configured), configured);
  assert.throws(() => trialApiBase("https://live.example.test/api", "https://expo.example.test"));
  assert.throws(() => trialApiBase(undefined, "https://expo.example.test"));
  assert.throws(() => trialApiBase(configured, "http://expo.example.test"));
});
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateApiBase, resolveApiRoute, assertTrialIdentity } from "./api-target.ts";

test("trial requests retain their isolated prefix for every kiosk API", () => {
  for (const route of ["/api/menu", "/api/opening-hours", "/api/ordering-status", "/api/orders/kiosk-checkout", "/api/kiosk/redeem-prize-code"]) {
    assert.equal(resolveApiRoute("https://example.test/kiosk-trial/api/", route, "trial"), `https://example.test/kiosk-trial${route}`);
  }
});
test("trial cannot use a live, missing, ambiguous or credential-bearing base", () => {
  for (const url of ["https://example.test", "https://example.test/api", "http://example.test/kiosk-trial/api",
    "https://u:p@example.test/kiosk-trial/api", "https://example.test/kiosk-trial/api?fallback=/api",
    "https://example.test/kiosk-trial/api#live"]) {
    assert.throws(() => validateApiBase(url, "trial"));
  }
  assert.throws(() => validateApiBase("https://example.test/kiosk-trial/api", "trila"));
  assert.throws(() => validateApiBase("https://example.test/kiosk-trial/api"));
});
test("absolute URLs and traversal cannot escape the configured endpoint", () => {
  for (const route of ["https://live.test/api/menu", "//live.test/api/menu", "/api/../menu", "/api/%2e%2e/menu", "/api//menu"]) {
    assert.throws(() => resolveApiRoute("https://example.test/kiosk-trial/api", route, "trial"));
  }
});
test("live origin and /api configurations keep their existing route semantics", () => {
  for (const base of ["https://example.test", "https://example.test/api/"]) {
    assert.equal(resolveApiRoute(base, "/api/menu"), "https://example.test/api/menu");
  }
});
test("trial server identity is explicit, not just a successful HTTP response", () => {
  assertTrialIdentity({ mode: "kiosk-trial", simulated: true, livePayments: false });
  for (const response of [{ ok: true }, { mode: "production" }, { mode: "kiosk-trial", simulated: true, livePayments: true }, null]) {
    assert.throws(() => assertTrialIdentity(response));
  }
});
