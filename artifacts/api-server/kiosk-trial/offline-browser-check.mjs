import { chromium } from "playwright";
import { mkdirSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

if (!process.env.REPLIT_DEV_DOMAIN) throw new Error("Development browser only");
const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const libraries = [
  ...(process.env.NIX_LDFLAGS?.match(/(?:^|\s)-L(\S+)/g) ?? []).map(s => s.trim().slice(2)),
  ...readdirSync("/nix/store").filter(s => /-(?:mesa|mesa-libgbm|alsa-lib)-/.test(s)).map(s => `/nix/store/${s}/lib`),
];
const browser = await chromium.launch({
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: [...libraries, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
});
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const page = await context.newPage();
const writes = [];
const errors = [];
page.on("pageerror", error => errors.push(error.message));
// This check must NEVER create even a simulated order or payment attempt.
await page.route("**/*", route => {
  const request = route.request();
  if (request.method() !== "GET" || (new URL(request.url()).pathname.includes("/api/") &&
      !new URL(request.url()).pathname.startsWith("/kiosk-trial/api/"))) {
    writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
    return route.abort();
  }
  return route.continue();
});
try {
  const menu = await (await page.request.get(`${origin}/kiosk-trial/api/menu`)).json();
  const water = menu.find(c => c.name === "Soft Drinks")?.items.find(i => i.name === "Bottled Water" && !i.soldOut);
  assert(water);
  await page.goto(`${origin}/kiosk-trial/app/`);
  await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
  await page.getByText("Soft Drinks", { exact: true }).first().click({ force: true });
  await page.getByTestId(`product-tile-${water.id}`).click({ force: true });
  await page.getByTestId("kiosk-checkout-open").evaluate(node => node.click());
  await page.getByText("Continue", { exact: true }).last().evaluate(node => node.click());
  await page.getByPlaceholder("First name").fill("Offline Fixture");
  await page.getByTestId("fulfilment-collect").evaluate(node => node.click());
  const pay = page.getByTestId("protected-pay-submit");
  await page.waitForFunction(() => document.querySelector('[data-testid="protected-pay-submit"]')?.getAttribute("aria-disabled") !== "true");
  await context.setOffline(true);
  await page.getByTestId("kiosk-offline-banner").first().waitFor();
  assert.equal(await pay.getAttribute("aria-disabled"), "true");
  const output = fileURLToPath(new URL("../../../generated-artifacts/kiosk-trial-results/", import.meta.url));
  mkdirSync(output, { recursive: true });
  await page.screenshot({ path: `${output}/offline-payment-paused.png` });
  await context.setOffline(false);
  await page.waitForFunction(() => document.querySelector('[data-testid="protected-pay-submit"]')?.getAttribute("aria-disabled") !== "true", null, { timeout: 15000 });
  assert.equal(await page.getByTestId("kiosk-offline-banner").count(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log("Passed: actual browser offline event displayed a warning and disabled payment; reconnection re-enabled it. No writes or checkout attempts.");
} finally {
  await context.setOffline(false);
  await browser.close();
}
