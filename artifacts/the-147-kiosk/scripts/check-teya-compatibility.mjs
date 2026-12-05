/**
 * Read-only compatibility investigation, NOT native generation or compilation.
 * Intentionally exits 1 while the selected SDK exceeds the installed baseline.
 * Does not read credentials or change app/native/build configuration.
 */
import { createRequire } from "node:module";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SDK_VERSION = "1.10.0"; // Investigation pin only; NOT an app dependency.
const AAR_SHA256 = "d394fc996ac98cb492a67a5890e8bd7571d1ba364c34e3c1cf9cdaaad6c3cd6f";
const MAVEN = "https://repo.maven.apache.org/maven2/com/teya/epos";

export function versionValue(text, key) {
  const value = text.match(new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, "m"))?.[1];
  if (!value) throw new Error(`Missing version: ${key}`);
  return value;
}

export function kotlinModuleVersion(bytes) {
  if (bytes.length < 16 || bytes.readUInt32BE(0) !== 3) {
    throw new Error("Unrecognised Kotlin module metadata header");
  }
  return [4, 8, 12].map(offset => bytes.readUInt32BE(offset)).join(".");
}

export function compareVersions(a, b) {
  const left = a.split(".").map(Number), right = b.split(".").map(Number);
  if ([...left, ...right].some(n => !Number.isInteger(n))) throw new Error("Invalid numeric version");
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const delta = (left[i] ?? 0) - (right[i] ?? 0);
    if (delta) return Math.sign(delta);
  }
  return 0;
}

export function assess(baseline, sdk) {
  const blockers = [];
  if (Number(baseline.compileSdk) < Number(sdk.minCompileSdk)) {
    blockers.push(`compileSdk ${baseline.compileSdk} is below SDK AAR minimum ${sdk.minCompileSdk}`);
  }
  // Do not equate a newer Kotlin stdlib with its producer compiler: inspect the
  // published module header too. Kotlin allows one newer minor metadata version.
  const [major, minor] = baseline.kotlin.split(".").map(Number);
  const [sdkMajor, sdkMinor] = sdk.kotlinMetadata.split(".").map(Number);
  if (major !== sdkMajor || sdkMinor > minor + 1) {
    blockers.push(`Kotlin ${baseline.kotlin} cannot read Kotlin module metadata ${sdk.kotlinMetadata}`);
  }
  if (compareVersions(baseline.agp, "8.13.2") < 0) {
    blockers.push(`AGP ${baseline.agp} is below Teya's documented minimum 8.13.2`);
  }
  return blockers;
}

async function fetchBytes(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`Public Maven request failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

function unzip(file, entry) {
  const result = spawnSync("unzip", ["-p", file, entry], { maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`Cannot inspect archive entry ${entry}; unzip must be installed`);
  return result.stdout;
}

async function main() {
  const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const require = createRequire(path.join(app, "package.json"));
  const rn = path.dirname(require.resolve("react-native/package.json"));
  const rnRequire = createRequire(path.join(rn, "package.json"));
  const plugin = path.dirname(rnRequire.resolve("@react-native/gradle-plugin/package.json"));
  const catalog = readFileSync(path.join(rn, "gradle/libs.versions.toml"), "utf8");
  const pluginCatalog = readFileSync(path.join(plugin, "gradle/libs.versions.toml"), "utf8");
  const baseline = {
    expo: require("expo/package.json").version,
    reactNative: require("react-native/package.json").version,
    minSdk: versionValue(catalog, "minSdk"),
    compileSdk: versionValue(catalog, "compileSdk"),
    targetSdk: versionValue(catalog, "targetSdk"),
    kotlin: versionValue(catalog, "kotlin"),
    agp: versionValue(pluginCatalog, "agp"),
    provenance: "Installed kiosk dependency catalogs; not a resolved Gradle build",
  };
  const outputRoot = path.resolve(app, "../../generated-artifacts");
  mkdirSync(outputRoot, { recursive: true });
  const temp = mkdtempSync(path.join(outputRoot, "teya-inspection-"));
  try {
    const artifact = `unified-sdk-poslink-android/${SDK_VERSION}/unified-sdk-poslink-android-${SDK_VERSION}`;
    const [aar, moduleBytes] = await Promise.all([
      fetchBytes(`${MAVEN}/${artifact}.aar`),
      fetchBytes(`${MAVEN}/${artifact}.module`),
    ]);
    const hash = createHash("sha256").update(aar).digest("hex");
    if (hash !== AAR_SHA256) throw new Error("Pinned Teya AAR checksum changed; re-investigate before proceeding");
    const aarPath = path.join(temp, "poslink.aar"), jarPath = path.join(temp, "classes.jar");
    writeFileSync(aarPath, aar);
    writeFileSync(jarPath, unzip(aarPath, "classes.jar"));
    const properties = unzip(aarPath, "META-INF/com/android/build/gradle/aar-metadata.properties").toString();
    const minCompileSdk = properties.match(/^minCompileSdk=(\d+)$/m)?.[1];
    if (!minCompileSdk) throw new Error("Published AAR did not declare minCompileSdk");
    const metadata = unzip(jarPath, "META-INF/*.kotlin_module");
    const module = JSON.parse(moduleBytes.toString());
    const kotlin = module.variants.flatMap(v => v.dependencies ?? [])
      .find(d => d.group === "org.jetbrains.kotlin" && d.module === "kotlin-stdlib")?.version?.requires;
    if (!kotlin) throw new Error("Published Gradle module did not declare Kotlin stdlib");
    const sdk = {
      candidate: `com.teya.epos:unified-sdk:${SDK_VERSION}`,
      inspectedAndroidComponent: `com.teya.epos:unified-sdk-poslink-android:${SDK_VERSION}`,
      aarSha256: hash, minCompileSdk, kotlinStdlib: kotlin,
      kotlinMetadata: kotlinModuleVersion(metadata),
    };
    const blockers = assess(baseline, sdk);
    console.log(JSON.stringify({
      status: blockers.length ? "BLOCKED_BASELINE" : "NATIVE_VALIDATION_REQUIRED",
      baseline, sdk, blockers,
      caveats: [
        "No Gradle resolution, native generation, bridge compilation, APK, pairing or payment was tested.",
        "Clearing these baseline checks does not prove Expo/toolchain compatibility.",
        "See TEYA_STAGING.md for the conflicting published AGP/API requirements and next steps.",
      ],
    }, null, 2));
    // A baseline inspection must never be mistaken for a successful native check.
    process.exitCode = blockers.length ? 1 : 2;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error("Teya compatibility inspection could not finish. Check network, installed kiosk dependencies and unzip.");
    process.exitCode = 2;
  });
}
