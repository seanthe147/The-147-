import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { validateTrial } = createRequire(import.meta.url)("./validate-trial.cjs");
test("trial builds require the isolated API even before installing dependencies", () => {
  for (const base of [undefined, "https://example.test/api", "http://example.test/kiosk-trial/api", "https://example.test/kiosk-trial/api?x=1"]) {
    assert.throws(() => validateTrial({ EAS_BUILD_PROFILE: "trial", EXPO_PUBLIC_KIOSK_MODE: "trial", EXPO_PUBLIC_API_BASE_URL: base }));
  }
  assert.throws(() => validateTrial({ EAS_BUILD_PROFILE: "trial" }));
  validateTrial({ EAS_BUILD_PROFILE: "trial", EXPO_PUBLIC_KIOSK_MODE: "trial", EXPO_PUBLIC_API_BASE_URL: "https://example.test/kiosk-trial/api" });
});
test("adding the hook does not change existing non-trial build behavior", () => {
  validateTrial({ EAS_BUILD_PROFILE: "production" });
});
