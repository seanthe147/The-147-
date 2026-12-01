import { chromium } from "playwright";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

if (!process.env.REPLIT_DEV_DOMAIN) throw new Error("Run this only in the development workspace");
const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const output = fileURLToPath(new URL("../../../generated-artifacts/kiosk-trial-results/", import.meta.url));
mkdirSync(output, { recursive: true });
const libs = [
  ...(process.env.NIX_LDFLAGS?.match(/(?:^|\s)-L(\S+)/g) ?? []).map(s => s.trim().slice(2)),
  ...readdirSync("/nix/store").filter(s => /-(?:mesa|mesa-libgbm|alsa-lib)-/.test(s)).map(s => `/nix/store/${s}/lib`),
];
const browser = await chromium.launch({
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: [...libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
const unsafeRequests = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/*", route => {
  const url = new URL(route.request().url());
  if ((url.pathname.startsWith("/api/") ||
      (url.pathname.includes("/api/") && !url.pathname.startsWith("/kiosk-trial/api/")))) {
    unsafeRequests.push(url.pathname);
    return route.abort();
  }
  return route.continue();
});
const activate = locator => locator.evaluate(element => element.click());
try {
  const control = await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  });
  assert.equal(control.status(), 200);
  const menuResponse = await page.request.get(`${origin}/kiosk-trial/api/menu`);
  assert.equal(menuResponse.status(), 200);
  const menu = await menuResponse.json();
  const water = menu.flatMap(category => category.items ?? []).find(item => item.name === "Bottled Water" && !item.soldOut);
  assert(water, "A live menu item is needed for this isolated simulated checkout");

  await page.goto(`${origin}/kiosk-trial/app/`);
  await activate(page.getByTestId("opening-hours-open"));
  await page.getByText("Opening Hours", { exact: true }).waitFor();
  const hoursResponse = await page.request.get(`${origin}/kiosk-trial/api/opening-hours`);
  assert.equal(hoursResponse.status(), 200);
  const sharedHoursResponse = await page.request.get(`${origin}/api/opening-hours`);
  assert.equal(sharedHoursResponse.status(), 200);
  const hours = await hoursResponse.json();
  assert.deepEqual(hours, await sharedHoursResponse.json());
  for (const day of hours.days) {
    const row = page.getByTestId(`opening-hours-${day.day}`);
    await row.waitFor();
    assert((await row.innerText()).includes(day.hours));
  }
  await page.screenshot({ path: path.join(output, "opening-hours.png") });
  await activate(page.getByTestId("opening-hours-close"));
  await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
  await page.getByText("Beer", { exact: true }).first().waitFor({ timeout: 20_000 });
  await page.getByText("Soft Drinks", { exact: true }).first().click({ force: true });
  await page.getByTestId(`product-tile-${water.id}`).click({ force: true });
  await page.getByText("View Order", { exact: true }).waitFor();
  await activate(page.getByText("View Order", { exact: true }).last());
  await activate(page.getByText("Continue", { exact: true }).last());
  await page.getByPlaceholder("First name").fill("Trial Member");
  await activate(page.getByRole("button", { name: "Scan member QR" }));
  const lookupResponse = page.waitForResponse(response =>
    response.url().endsWith("/api/orders/kiosk-member-discount") && response.request().method() === "POST");
  await activate(page.getByTestId("trial-member-qr"));
  const lookup = await lookupResponse;
  assert.equal(lookup.headers()["x-kiosk-trial"], "simulation-only");
  assert.deepEqual(await lookup.json(), { eligible: true, discountPercent: 10, simulated: true });
  await page.getByText("Test member accepted · 10% simulated discount", { exact: true }).waitFor();
  await activate(page.getByTestId("table-key-1"));
  await activate(page.getByTestId("table-key-2"));
  const checkoutResponse = page.waitForResponse(response =>
    response.url().endsWith("/api/orders/kiosk-checkout") && response.request().method() === "POST");
  await activate(page.getByText("Pay by card", { exact: true }));
  const checkout = await checkoutResponse;
  const order = await checkout.json();
  const expected = water.price - Math.round(water.price * 0.1);
  assert.equal(order.memberDiscountPercent, 10);
  assert.equal(order.memberDiscountApplied, true);
  assert.equal(order.totalPence, expected);
  assert.equal(order.receipt.totalPence, expected);
  assert.equal(order.simulated, true);
  assert.equal(await page.getByText("Test order received", { exact: true }).count(), 1);
  assert.deepEqual(errors, []);
  assert.deepEqual(unsafeRequests, []);
  await page.screenshot({ path: path.join(output, "member-qr-simulated-checkout.png") });
  await activate(page.getByText("Done", { exact: true }));
  await page.getByText("Tap to Start Your Order", { exact: true }).waitFor();
  await activate(page.getByText("Tap to Start Your Order", { exact: true }));
  await page.getByText("Beer", { exact: true }).first().waitFor({ timeout: 20_000 });
  await activate(page.getByText("Soft Drinks", { exact: true }).first());
  await page.getByTestId(`product-tile-${water.id}`).click({ force: true });
  await page.getByText("View Order", { exact: true }).waitFor();
  await activate(page.getByText("View Order", { exact: true }).last());
  await page.waitForTimeout(21_000);
  assert.equal(await page.getByText("Would you like to continue?", { exact: true }).count(), 0);
  await page.waitForTimeout(10_000);
  await page.getByText("Would you like to continue?", { exact: true }).waitFor({ timeout: 5000 });
  await activate(page.getByTestId("idle-continue"));
  await page.getByText("Your order", { exact: true }).waitFor();
  await page.waitForTimeout(31_000);
  await page.getByText("Would you like to continue?", { exact: true }).waitFor({ timeout: 5000 });
  await page.waitForTimeout(11_000);
  await page.getByText("Tap to Start Your Order", { exact: true }).waitFor({ timeout: 5000 });
  await activate(page.getByText("Tap to Start Your Order", { exact: true }));
  await page.getByText("Beer", { exact: true }).first().waitFor({ timeout: 20_000 });
  await activate(page.getByText("Soft Drinks", { exact: true }).first());
  await page.getByTestId(`product-tile-${water.id}`).click({ force: true });
  await activate(page.getByText("View Order", { exact: true }).last());
  await page.waitForTimeout(31_000);
  await page.getByText("Would you like to continue?", { exact: true }).waitFor({ timeout: 5000 });
  await activate(page.getByTestId("idle-start-over"));
  await page.getByText("Tap to Start Your Order", { exact: true }).waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
  assert.deepEqual(unsafeRequests, []);
  writeFileSync(path.join(output, "member-qr-browser-results.json"), JSON.stringify({
    result: "passed",
    simulated: true,
    memberDiscountPercent: order.memberDiscountPercent,
    totalPence: order.totalPence,
    idlePrompt: "30-second warning; Continue kept the cart; no response timed out at 40 seconds; Start over cleared the cart",
    errors,
    unsafeRequests,
  }, null, 2));
  console.log(`Passed: opening hours loaded; trial QR applied 10% to ${water.name}; Continue, Start over and the 40-second timeout passed; no live checkout or unprefixed API request.`);
} catch (error) {
  await page.screenshot({ path: path.join(output, "member-qr-browser-failure.png") }).catch(() => {});
  console.error(`${error.stack}\nBrowser errors: ${JSON.stringify(errors)}\nUnsafe requests: ${JSON.stringify(unsafeRequests)}`);
  process.exitCode = 1;
} finally {
  await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  }).catch(() => {});
  await browser.close();
}
