import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkLiveConfiguration, probeLiveCustomerEndpoint } from "./check-live-customer-rollout.mjs";

const read = name => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
const base = read("eas.json").build["sunmi-live"].env.EXPO_PUBLIC_API_BASE_URL;

test("live configuration agrees across profiles without changing the trial", () => {
  assert.equal(checkLiveConfiguration(read("app.json"), read("eas.json"), base), base);
  for (const unsafe of ["http://example.com/api", "https://example.com/kiosk-trial/api", `${base}?token=value`]) {
    assert.throws(() => checkLiveConfiguration(read("app.json"), read("eas.json"), unsafe));
  }
  const eas = read("eas.json");
  eas.build["sunmi-live"].channel = "sunmi-trial";
  assert.throws(() => checkLiveConfiguration(read("app.json"), eas, base), /trial channel/);
});

test("live preflight only submits an empty reference and rejects missing or simulated routes", async () => {
  await probeLiveCustomerEndpoint(base, async (url, options) => {
    assert.equal(url, `${base}/orders/kiosk-customer`);
    assert.deepEqual(JSON.parse(options.body), { reference: "" });
    assert.equal(options.redirect, "error");
    return new Response(JSON.stringify({ message: "Scan a valid customer QR code." }), { status: 400 });
  });
  for (const status of [200, 401, 404, 429, 500]) {
    await assert.rejects(probeLiveCustomerEndpoint(base, async () => new Response("{}", { status })));
  }
  await assert.rejects(probeLiveCustomerEndpoint(base, async () =>
    new Response(JSON.stringify({ message: "trial", simulated: true }), { status: 400 })), /simulation/);
});
