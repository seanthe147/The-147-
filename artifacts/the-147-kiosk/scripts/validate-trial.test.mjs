import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const { validateTrial } = createRequire(import.meta.url)("./validate-trial.cjs");
const appDir = path.resolve(import.meta.dirname, "..");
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
test("live Sunmi profile uses the published API and a distinct internal channel", () => {
  const eas = JSON.parse(fs.readFileSync(path.join(appDir, "eas.json"), "utf8"));
  const app = JSON.parse(fs.readFileSync(path.join(appDir, "app.json"), "utf8")).expo;
  const live = eas.build["sunmi-live"];
  assert.deepEqual(app.extra.easConfig.build["sunmi-live"], live);
  assert.equal(live.env.EXPO_PUBLIC_KIOSK_MODE, "live");
  assert.equal(live.env.EXPO_PUBLIC_API_BASE_URL, "https://the147bradford.replit.app/api");
  assert.equal(live.channel, "sunmi-live");
  assert.equal(live.distribution, "internal");
  assert.equal(live.android.buildType, "apk");
  assert.equal(live.autoIncrement, false);
  assert.equal(app.android.versionCode, 8);
  assert.equal(app.version, "1.0.4");
  assert.equal(app.runtimeVersion, "1.0.4");
});
