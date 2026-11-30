// Dependency-free: this also runs before cloud dependency installation.
const fs = require("node:fs");
const path = require("node:path");

function validateTrial(env, appDir = path.resolve(__dirname, "..")) {
  const isTrial = env.EAS_BUILD_PROFILE === "trial" || env.EXPO_PUBLIC_KIOSK_MODE === "trial";
  if (!isTrial) return;
  if (env.EXPO_PUBLIC_KIOSK_MODE !== "trial") throw new Error("Trial builds require explicit trial mode");
  let url;
  try { url = new URL(env.EXPO_PUBLIC_API_BASE_URL); } catch { throw new Error("Trial API URL is required"); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname.replace(/\/+$/, "") !== "/kiosk-trial/api") {
    throw new Error("Trial builds require an isolated HTTPS /kiosk-trial/api URL");
  }
  const config = JSON.parse(fs.readFileSync(path.join(appDir, "app.json"), "utf8")).expo;
  const eas = JSON.parse(fs.readFileSync(path.join(appDir, "eas.json"), "utf8"));
  if (!config.plugins.includes("./plugins/withKioskTrial")) {
    throw new Error("Trial builds must disable production OTA updates through the trial plugin");
  }
  if (JSON.stringify(config.extra.easConfig.build.trial) !== JSON.stringify(eas.build.trial)) {
    throw new Error("Trial build profiles must agree");
  }
  if (eas.build.trial.distribution !== "internal" || eas.build.trial.android.buildType !== "apk" ||
      eas.build.trial.channel !== "sunmi-trial" || eas.build.trial.autoIncrement !== false) {
    throw new Error("Trial must remain an internal APK on its isolated update channel");
  }
}
module.exports = { validateTrial };
if (require.main === module) {
  try { validateTrial(process.env); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
}
