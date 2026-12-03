// Read-only smoke test. Start the API workflow before running this script.
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { readdirSync, mkdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const { createPublicServer } = require("../the-147/server/serve.js");
const nix = [
  ...(process.env.NIX_LDFLAGS?.match(/(?:^|\s)-L(\S+)/g) ?? []).map(f => f.trim().slice(2)),
  ...readdirSync("/nix/store").filter(n => /-(?:mesa|mesa-libgbm|alsa-lib)-/.test(n)).map(n => path.join("/nix/store", n, "lib")),
].join(":");
const browser = await chromium.launch({
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: [nix, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
});
const readPublic = async endpoint => {
  const r = await fetch("http://localhost:80" + endpoint);
  if (!r.ok) throw Error("HTTP " + r.status);
  return r.json();
};
// Exercise the real standalone production handlers, with the existing public
// API feeds routed through the workspace proxy. No native manifests are changed.
const server = createPublicServer(readPublic);
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
mkdirSync("../../generated-artifacts/public-content", { recursive: true });
try {
  const nojs = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await nojs.newPage();
  for (const route of ["/", "/contact", "/about", "/events", "/order"]) {
    const response = await page.goto(origin + route, { waitUntil: "domcontentloaded", timeout: 45000 });
    assert.equal(response.status(), 200, route);
    assert.equal(await page.locator("h1").count(), 1);
    assert.equal(await page.locator("body").evaluate(el => el.scrollWidth > innerWidth), false, "Overflow " + route);
    assert.ok((await page.locator("main").innerText()).length > 350, route + " substantive text");
    if (route === "/") await page.screenshot({ path: "../../generated-artifacts/public-content/home-mobile.jpg", fullPage: true });
    console.log(route + ": readable without JavaScript, no mobile overflow");
  }
  const plans = await readPublic("/api/membership/plans");
  assert.ok(plans.length, "Seed at least one public plan to exercise the membership comparison");
  await page.goto("http://localhost:80/membership", { waitUntil: "domcontentloaded" });
  await page.locator("#plansGrid .plan-card").first().waitFor({ state: "visible" });
  const priceText = await page.locator("#plansGrid").innerText();
  for (const plan of plans) {
    assert.ok(priceText.toLowerCase().includes(plan.name.toLowerCase()));
    for (const price of [plan.priceMonthly, plan.priceAnnual].filter(p => p != null)) {
      assert.ok(priceText.includes(new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(price / 100)));
    }
    if (plan.minimumTermMonths) assert.ok(priceText.includes(`${plan.minimumTermMonths}-month minimum term`));
  }
  assert.equal(await page.locator("#billingToggle").isVisible(), false);
  await page.screenshot({ path: "../../generated-artifacts/public-content/membership-nojs.jpg", fullPage: true });
  console.log("/membership: prices, terms and benefits visible without JavaScript");

  const js = await browser.newContext({ viewport: { width: 1200, height: 1000 } });
  const enhanced = await js.newPage();
  const errors = [];
  enhanced.on("pageerror", e => errors.push(e.message));
  await enhanced.goto("http://localhost:80/membership", { waitUntil: "networkidle" });
  for (const frequency of ["annual", "monthly"]) {
    if (!plans.some(p => p[frequency === "annual" ? "priceAnnual" : "priceMonthly"] != null)) continue;
    await enhanced.locator(frequency === "annual" ? "#freqAnnual" : "#freqMonthly").click();
    await enhanced.locator(".plan-price").first().waitFor();
    assert.equal(await enhanced.locator(frequency === "annual" ? "#freqAnnual" : "#freqMonthly").getAttribute("aria-pressed"), "true");
  }
  await enhanced.locator(".plan-cta").first().click();
  await enhanced.locator("#joinModal").waitFor({ state: "visible" });
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log("/membership: billing toggles and join dialog work; no payment or registration submitted");
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
