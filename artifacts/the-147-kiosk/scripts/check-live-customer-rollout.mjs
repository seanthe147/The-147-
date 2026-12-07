import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = name => JSON.parse(readFileSync(resolve(root, name), "utf8"));

export function checkLiveConfiguration(app, eas, base) {
  const url = new URL(base);
  assert.equal(url.protocol, "https:", "Use the verified published HTTPS API");
  assert(!url.username && !url.password && !url.search && !url.hash, "API URL must not contain credentials or parameters");
  assert.equal(url.pathname.replace(/\/+$/, ""), "/api", "Live API must use /api, never the trial API");
  const profile = eas.build?.["sunmi-live"];
  assert(profile, "Missing dedicated sunmi-live profile");
  assert.equal(profile.channel, "sunmi-live", "Never release live customer check-in to the trial channel");
  assert.equal(profile.environment, "production");
  assert.equal(profile.distribution, "internal");
  assert.equal(profile.android?.buildType, "apk");
  assert(Number(profile.node?.split(".")[0]) >= 22, "The kiosk toolchain requires Node 22+");
  assert.equal(profile.env?.EXPO_PUBLIC_KIOSK_MODE, "live");
  assert.equal(profile.env?.EXPO_PUBLIC_API_BASE_URL?.replace(/\/+$/, ""), `${url.origin}/api`,
    "Live profile API does not match the verified published API");
  assert.deepEqual(app.expo.extra?.easConfig?.build?.["sunmi-live"], profile,
    "The duplicated live profile must agree with eas.json");
  assert.equal(app.expo.android?.package, "com.the147bradford.kiosk", "Preserve kiosk identity");
  return `${url.origin}/api`;
}

// Deliberately invalid input: no genuine QR, customer lookup, order, charge or
// points operation. This checks route availability, not live eligibility.
export async function probeLiveCustomerEndpoint(base, fetcher = fetch) {
  const response = await fetcher(`${base}/orders/kiosk-customer`, {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reference: "" }),
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 400,
    `Live customer check-in readiness blocked: expected input rejection (400), received ${response.status}. Publish/verify the backend first.`);
  const result = await response.json();
  assert(result && typeof result.message === "string" && result.message.length > 0,
    "Expected the kiosk customer endpoint's JSON validation response");
  assert.equal(result.simulated, undefined, "Never treat a simulation response as live readiness");
  return true;
}

async function main(args) {
  const value = args.indexOf("--api-base");
  assert(value >= 0 && args[value + 1], "Pass --api-base with the API from verified deployment information");
  assert(args.every((arg, index) => index === value || index === value + 1 || arg === "--probe"),
    "Unknown argument");
  const base = checkLiveConfiguration(read("app.json"), read("eas.json"), args[value + 1]);
  console.log("PASS: dedicated live profile, API target and duplicated configuration agree.");
  if (args.includes("--probe")) {
    await probeLiveCustomerEndpoint(base);
    console.log("PASS: published customer endpoint rejects invalid input with the expected response.");
  } else {
    console.log("NOT CHECKED: published customer endpoint (add --probe for the invalid-input-only check).");
  }
  console.log("NOT CHECKED: installed native channel, scanner, real sale association, terminal payment or Square points credit.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
