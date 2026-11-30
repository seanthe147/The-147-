const { withAndroidManifest } = require("expo/config-plugins");

module.exports = function withKioskTrial(config) {
  if (process.env.EXPO_PUBLIC_KIOSK_MODE !== "trial") return config;
  // A test APK must not receive a production OTA on a later cold launch.
  // The Android package/signing identity remains unchanged.
  config.updates = {
    ...config.updates,
    enabled: false,
    checkAutomatically: "NEVER",
    requestHeaders: { "expo-channel-name": "sunmi-trial" },
  };
  return withAndroidManifest(config, mod => {
    const app = mod.modResults.manifest.application?.[0];
    if (!app) throw new Error("Android application manifest is missing");
    const metadata = app["meta-data"] ?? [];
    app["meta-data"] = metadata.filter(entry => entry.$?.["android:name"] !== "expo.modules.updates.ENABLED");
    app["meta-data"].push({
      $: { "android:name": "expo.modules.updates.ENABLED", "android:value": "false" },
    });
    return mod;
  });
};
