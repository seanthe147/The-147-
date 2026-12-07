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

test("trial enables launch-check OTA on its isolated channel without changing identity", async () => {
  const previous = process.env.EXPO_PUBLIC_KIOSK_MODE;
  process.env.EXPO_PUBLIC_KIOSK_MODE = "trial";
  try {
    const config = withTrial({
      name: "Kiosk", slug: "kiosk", android: { package: "com.the147bradford.kiosk" },
      updates: { url: "https://u.expo.dev/example", enabled: false, requestHeaders: { "expo-channel-name": "production" } },
    });
    assert.equal(config.android.package, "com.the147bradford.kiosk");
    assert.equal(config.updates.url, "https://u.expo.dev/example");
    assert.equal(config.updates.enabled, true);
    assert.equal(config.updates.checkAutomatically, "ON_LOAD");
    assert.equal(config.updates.fallbackToCacheTimeout, 0);
    assert.equal(config.updates.useEmbeddedUpdate, true);
    assert.deepEqual(config.updates.requestHeaders, { "expo-channel-name": "sunmi-trial" });
    const apply = modResults => config.mods.android.manifest({
      ...config, modResults,
      modRequest: { nextMod: value => value },
    });
    let result = await apply({ manifest: { application: [{ "meta-data": [
      { $: { "android:name": "expo.modules.updates.ENABLED", "android:value": "false" } },
      { $: { "android:name": "expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH", "android:value": "NEVER" } },
      { $: { "android:name": "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY", "android:value": '{"expo-channel-name":"production"}' } },
      { $: { "android:name": "unrelated", "android:value": "preserved" } },
    ] }] } });
    result = await apply(result.modResults);
    const entries = result.modResults.manifest.application[0]["meta-data"];
    const expected = {
      "expo.modules.updates.ENABLED": "true",
      "expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH": "ALWAYS",
      "expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS": "0",
      "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY": '{"expo-channel-name":"sunmi-trial"}',
      unrelated: "preserved",
    };
    assert.equal(entries.length, Object.keys(expected).length);
    for (const [name, value] of Object.entries(expected)) {
      const matches = entries.filter(entry => entry.$["android:name"] === name);
      assert.equal(matches.length, 1);
      assert.equal(matches[0].$["android:value"], value);
    }
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_KIOSK_MODE;
    else process.env.EXPO_PUBLIC_KIOSK_MODE = previous;
  }
});
