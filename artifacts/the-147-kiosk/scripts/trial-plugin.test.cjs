const { test } = require("node:test");
const assert = require("node:assert/strict");
const withTrial = require("../plugins/withKioskTrial");

test("non-trial configuration preserves existing update behavior", () => {
  const previous = process.env.EXPO_PUBLIC_KIOSK_MODE;
  delete process.env.EXPO_PUBLIC_KIOSK_MODE;
  try {
    const config = { name: "Kiosk", slug: "kiosk", updates: { requestHeaders: { "expo-channel-name": "production" } } };
    assert.equal(withTrial(config), config);
    assert.equal(config.updates.enabled, undefined);
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_KIOSK_MODE;
    else process.env.EXPO_PUBLIC_KIOSK_MODE = previous;
  }
});
test("trial disables updates in config and native Android metadata without changing identity", async () => {
  const previous = process.env.EXPO_PUBLIC_KIOSK_MODE;
  process.env.EXPO_PUBLIC_KIOSK_MODE = "trial";
  try {
    const config = withTrial({
      name: "Kiosk", slug: "kiosk", android: { package: "com.the147bradford.kiosk" },
      updates: { requestHeaders: { "expo-channel-name": "production" } },
    });
    assert.equal(config.android.package, "com.the147bradford.kiosk");
    assert.equal(config.updates.enabled, false);
    assert.equal(config.updates.checkAutomatically, "NEVER");
    const result = await config.mods.android.manifest({
      ...config,
      modResults: { manifest: { application: [{ "meta-data": [
        { $: { "android:name": "expo.modules.updates.ENABLED", "android:value": "true" } },
      ] }] } },
      modRequest: { nextMod: value => value },
    });
    const values = result.modResults.manifest.application[0]["meta-data"].filter(entry => entry.$["android:name"] === "expo.modules.updates.ENABLED");
    assert.equal(values.length, 1);
    assert.equal(values[0].$["android:value"], "false");
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_KIOSK_MODE;
    else process.env.EXPO_PUBLIC_KIOSK_MODE = previous;
  }
});
