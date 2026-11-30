import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(appDir, "../..");
const source = path.join(root, "generated-artifacts/kiosk-trial-source");
const output = path.join(root, "generated-artifacts/kiosk-trial-web");
const env = { ...process.env, EXPO_PUBLIC_KIOSK_MODE: "trial", CI: "1" };
createRequire(import.meta.url)("./validate-trial.cjs").validateTrial(env, appDir);
mkdirSync(path.dirname(source), { recursive: true });
rmSync(source, { recursive: true, force: true });
cpSync(appDir, source, {
  recursive: true,
  filter: filename => !["node_modules", ".expo", "dist", "android", "ios"].includes(path.basename(filename)),
});
symlinkSync(path.join(appDir, "node_modules"), path.join(source, "node_modules"), "dir");
// pnpm dependencies resolve outside the copied source directory. Export has no
// long-lived watcher, so including the workspace here does not change dev Metro.
const metroPath = path.join(source, "metro.config.js");
writeFileSync(metroPath, `${readFileSync(metroPath, "utf8")}\nmodule.exports.watchFolders = [${JSON.stringify(root)}];\n`);
// A separate STATIC web configuration: native app config and identity are unchanged.
const configPath = path.join(source, "app.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
config.expo.experiments.baseUrl = "/kiosk-trial/app";
writeFileSync(configPath, JSON.stringify(config, null, 2));
rmSync(output, { recursive: true, force: true });
const result = spawnSync("pnpm", ["exec", "expo", "export", "--platform", "web", "--output-dir", output], {
  cwd: source, env, stdio: "inherit",
});
if (result.status !== 0 || !existsSync(path.join(output, "index.html"))) {
  throw new Error("Trial web export failed");
}
