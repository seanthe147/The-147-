const { withAndroidManifest, withAppBuildGradle, withMainApplication, withDangerousMod } = require("expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

module.exports = function withSunmiPrinter(config) {
  config = withAndroidManifest(config, mod => {
    const manifest = mod.modResults.manifest;
    manifest.queries ??= [];
    if (!manifest.queries.length) manifest.queries.push({});
    const queries = manifest.queries[0];
    queries.package ??= [];
    for (const name of ["woyou.aidlservice.jiuiv5", "com.sunmi.extprinterservice"]) {
      if (!queries.package.some(entry => entry.$?.["android:name"] === name)) {
        queries.package.push({ $: { "android:name": name } });
      }
    }
    return mod;
  });
  config = withAppBuildGradle(config, mod => {
    if (!mod.modResults.contents.includes("com.sunmi:printerlibrary:1.0.24")) {
      mod.modResults.contents = mod.modResults.contents.replace(
        /dependencies\s*\{/,
        'dependencies {\n    implementation("com.sunmi:printerlibrary:1.0.24")'
      );
      if (!mod.modResults.contents.includes("com.sunmi:printerlibrary:1.0.24")) {
        throw new Error("Cannot register Sunmi printer dependency");
      }
    }
    return mod;
  });
  config = withMainApplication(config, mod => {
    if (mod.modResults.contents.includes("add(uk.co.the147.sunmi.The147SunmiPackage())")) return mod;
    const marker = "PackageList(this).packages.apply {";
    if (mod.modResults.language !== "kt" || !mod.modResults.contents.includes(marker)) {
      throw new Error("Sunmi printer registration requires the Expo Kotlin MainApplication template");
    }
    mod.modResults.contents = mod.modResults.contents.replace(
      marker, `${marker}\n              add(uk.co.the147.sunmi.The147SunmiPackage())`
    );
    return mod;
  });
  return withDangerousMod(config, ["android", async mod => {
    const target = path.join(mod.modRequest.platformProjectRoot, "app/src/main/java/uk/co/the147/sunmi");
    await fs.mkdir(target, { recursive: true });
    await fs.copyFile(path.join(__dirname, "sunmi/The147SunmiModule.kt"), path.join(target, "The147SunmiModule.kt"));
    return mod;
  }]);
};
