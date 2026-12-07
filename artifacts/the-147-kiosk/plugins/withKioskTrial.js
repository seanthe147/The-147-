const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withKioskTrial(config) {
  if (process.env.EXPO_PUBLIC_KIOSK_MODE !== "trial") return config;
  // Enable OTA only on the trial channel, never the static production header.
  // No JS-driven forced reload: download on launch and apply on a later launch.
  // The Android package/signing identity remains unchanged.
  config.updates = {
    ...config.updates,
    enabled: true,
    checkAutomatically: "ON_LOAD",
    fallbackToCacheTimeout: 0,
    useEmbeddedUpdate: true,
    requestHeaders: { "expo-channel-name": "sunmi-trial" },
  };
  return withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app) throw new Error("Android application manifest is missing");
    const values = {
      "expo.modules.updates.ENABLED": "true",
      "expo.modules.updates.EXPO_UPDATES_CHECK_ON_LAUNCH": "ALWAYS",
      "expo.modules.updates.EXPO_UPDATES_LAUNCH_WAIT_MS": "0",
      "expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY":
        JSON.stringify({ "expo-channel-name": "sunmi-trial" }),
    };
    const metadata = app["meta-data"] ?? [];
    app["meta-data"] = metadata.filter(entry =>
      !Object.hasOwn(values, entry.$?.["android:name"]));
    for (const [name, value] of Object.entries(values)) {
      app["meta-data"].push({ $: { "android:name": name, "android:value": value } });
    }
    return mod;
  });
};
