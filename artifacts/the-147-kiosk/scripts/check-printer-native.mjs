// Generate native output in an ignored copy; never add android/ to the app.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(app, "../../generated-artifacts/kiosk-printer-native");
mkdirSync(path.dirname(output), { recursive: true });
rmSync(output, { recursive: true, force: true });
cpSync(app, output, { recursive: true, filter: file => !["node_modules", ".expo", "android", "ios", "dist"].includes(path.basename(file)) });
symlinkSync(path.join(app, "node_modules"), path.join(output, "node_modules"), "dir");
const result = spawnSync("pnpm", ["exec", "expo", "prebuild", "--platform", "android", "--no-install"], {
  cwd: output, env: { ...process.env, CI: "1", EXPO_PUBLIC_KIOSK_MODE: "trial" }, stdio: "inherit",
});
assert.equal(result.status, 0, "Android prebuild failed");
const android = path.join(output, "android");
const gradle = readFileSync(path.join(android, "app/build.gradle"), "utf8");
assert(gradle.includes('implementation("com.sunmi:printerlibrary:1.0.24")'));
const manifest = readFileSync(path.join(android, "app/src/main/AndroidManifest.xml"), "utf8");
assert(manifest.includes('android:name="woyou.aidlservice.jiuiv5"'));
assert(manifest.includes('android:name="android.permission.CAMERA"'), "Camera permission for member QR scanning is missing");
assert(!manifest.split("\n").some(line =>
  line.includes('android:name="android.permission.RECORD_AUDIO"') && !line.includes('tools:node="remove"')),
"QR scanning must not request microphone access");
const config = JSON.parse(readFileSync(path.join(app, "app.json"), "utf8")).expo;
const application = readFileSync(path.join(android, `app/src/main/java/${config.android.package.replaceAll(".", "/")}/MainApplication.kt`), "utf8");
assert(application.includes("add(uk.co.the147.sunmi.The147SunmiPackage())"));
assert(existsSync(path.join(android, "app/src/main/java/uk/co/the147/sunmi/The147SunmiModule.kt")));
console.info("Verified printer native setup, QR-scanner camera permission and React package registration.");
console.info("This is not an APK compilation or a physical printer test.");
