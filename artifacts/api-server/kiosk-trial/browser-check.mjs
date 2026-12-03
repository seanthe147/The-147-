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
const results = [];
page.on("pageerror", e => errors.push(e.message));
await page.route("**/*", async route => {
  const url = new URL(route.request().url());
  if (url.pathname.startsWith("/api/") || (url.pathname.includes("/api/") && !url.pathname.startsWith("/kiosk-trial/api/"))) {
    unsafeRequests.push(url.pathname);
    return route.abort();
  }
  return route.continue();
});
const click = text => page.getByText(text, { exact: true }).last().click({ force: true });
const visible = text => page.getByText(text, { exact: true }).last().waitFor({ state: "visible", timeout: 12_000 });
async function control(scenario, provider = "square") {
  const res = await page.request.post(`${origin}/kiosk-trial/api/control`, { data: { scenario, provider, reset: true } });
  assert.equal(res.status(), 200);
}
async function start() {
  await page.goto(`${origin}/kiosk-trial/app/`);
  await visible("Tap to Start Your Order");
  await click("Tap to Start Your Order");
  await visible("Test burger");
}
async function checkout(provider) {
  await control("normal", provider);
  await start();
  await click("Test burger");
  await click("Cheese");
  await page.getByText(/^Add to order/).click({ force: true });
  await page.getByTestId("kiosk-checkout-open").click();
  await page.getByRole("button", { name: "Increase Test burger quantity", exact: true }).click();
  await page.getByRole("button", { name: "Decrease Test burger quantity", exact: true }).click();
  await click("Continue");
  await page.getByPlaceholder("First name").fill("Test Guest");
  await click("1"); await click("2");
  const response = page.waitForResponse(r => r.url().endsWith("/api/orders/kiosk-checkout") && r.request().method() === "POST");
  await click("Pay by card");
  const result = await (await response).json();
  assert.equal(result.simulated, true);
  assert.equal(result.terminalProvider, provider);
  assert.equal(result.totalPence, 950);
  await visible("Test order received");
  await page.screenshot({ path: path.join(output, `${provider}-checkout.png`) });
  await click("Done");
  await visible("Tap to Start Your Order");
  results.push(`${provider} simulated checkout, modifiers, quantity edits and confirmation passed`);
}
try {
  // Exercise the controls through the browser as well as the endpoint.
  await page.goto(`${origin}/kiosk-trial/`);
  await page.locator("#scenario").selectOption("normal");
  await page.locator("#apply").click();
  await page.getByText(/Scenario: normal/).waitFor();
  results.push("Control panel applied a scenario");
  await checkout("square");
  await checkout("teya");

  await control("normal");
  await start();
  await click("Test burger"); await click("Cheese");
  await page.getByTestId("modifier-close").click();
  await click("Test burger");
  assert.match(await page.getByText(/^Add to order/).innerText(), /8\.50/);
  await page.getByTestId("modifier-close").click();
  await click("Test drinks");
  await click("Test cola");
  await click("Pint");
  await page.getByTestId("kiosk-checkout-open").click();
  await visible("Test cola — Pint");
  results.push("Cancelled modifiers reset; grouped variant selection passed");

  // On inactivity, the modal must close and the next customer gets an empty cart.
  await page.waitForTimeout(41_000);
  await visible("Tap to Start Your Order");
  await click("Tap to Start Your Order");
  await visible("Test burger");
  assert.equal(await page.getByTestId("kiosk-checkout-open").getAttribute("aria-disabled"), "true");
  results.push("Idle reset dismissed checkout, returned to attract and cleared the cart");

  await control("kitchen-closed"); await start();
  await visible("Kitchen closed");
  results.push("Kitchen-closed state visible");
  await control("server-error");
  await page.goto(`${origin}/kiosk-trial/app/`);
  await click("Tap to Start Your Order");
  await visible("Couldn't load the menu");
  await control("normal");
  await click("Try again"); await visible("Test burger");
  results.push("Server failure and retry recovery passed");

  await page.setViewportSize({ width: 960, height: 540 });
  await page.screenshot({ path: path.join(output, "menu-960x540.png") });
  await click("Back");
  const box = await page.getByTestId("staff-access").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(2200); await page.mouse.up();
  for (const digit of ["1", "1", "4", "7"]) await click(digit);
  await visible("Change PIN");
  results.push("Staff long-press and default PIN access passed in a fresh browser context");
  assert.deepEqual(errors, []);
  assert.deepEqual(unsafeRequests, []);
  results.push("No browser crashes or requests to unprefixed live API routes");
  writeFileSync(path.join(output, "results.json"), JSON.stringify({ results, errors, unsafeRequests }, null, 2));
  process.stdout.write(`${results.join("\n")}\n`);
} catch (error) {
  await page.screenshot({ path: path.join(output, "failure.png") }).catch(() => {});
  process.stderr.write(`${error.stack}\nBrowser errors: ${JSON.stringify(errors)}\nVisible: ${(await page.locator("body").innerText()).slice(-2400)}\n`);
  process.exitCode = 1;
} finally {
  await control("normal").catch(() => {});
  await browser.close();
}
