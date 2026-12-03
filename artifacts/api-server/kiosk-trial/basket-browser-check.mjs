import { chromium } from "playwright";
import { mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

if (!process.env.REPLIT_DEV_DOMAIN) throw new Error("Development workspace only");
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
const unsafe = [];
page.on("pageerror", error => errors.push(error.message));
// Never submit an order or call an unprefixed API during layout/basket checks.
await page.route("**/*", route => {
  const request = route.request();
  const url = new URL(request.url());
  if ((url.pathname.includes("/api/") && !url.pathname.startsWith("/kiosk-trial/api/")) ||
      (url.pathname.includes("/api/") && request.method() !== "GET")) {
    unsafe.push(`${request.method()} ${url.pathname}`);
    return route.abort();
  }
  return route.continue();
});
const money = pence => `£${(pence / 100).toFixed(2)}`;
try {
  const control = await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  });
  assert.equal(control.status(), 200);
  const response = await page.request.get(`${origin}/kiosk-trial/api/menu`);
  assert.equal(response.status(), 200);
  const menu = await response.json();
  const drinks = menu.find(category => category.name === "Soft Drinks");
  const water = drinks?.items.find(item => item.name === "Bottled Water" && !item.soldOut);
  assert(water, "Live Bottled Water product required");
  await page.goto(`${origin}/kiosk-trial/app/`);
  await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
  await page.getByText("Soft Drinks", { exact: true }).first().click();
  const checkout = page.getByTestId("kiosk-checkout-open");
  const basket = page.getByTestId("kiosk-basket");
  await basket.waitFor();
  assert.equal(await checkout.getAttribute("aria-disabled"), "true");
  const tileBoxes = await page.locator('[data-testid^="product-tile-"]').evaluateAll(nodes =>
    nodes.map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; }));
  const firstRow = tileBoxes.filter(box => Math.abs(box.y - tileBoxes[0].y) < 2);
  assert.equal(firstRow.length, 4, "Exactly four product tiles in the first row");
  const basketBox = await basket.boundingBox();
  assert(firstRow.every(box => box.x + box.width <= basketBox.x + 2), "Basket must be to right of products");
  const tile = page.getByTestId(`product-tile-${water.id}`);
  await tile.click();
  const quantity = page.getByTestId(`basket-quantity-${water.variationId}`);
  await quantity.waitFor();
  assert.equal((await quantity.innerText()).trim(), "1");
  assert.equal((await page.getByTestId("basket-total").innerText()).trim(), money(water.price));
  await page.getByTestId(`basket-increase-${water.variationId}`).click();
  assert.equal((await quantity.innerText()).trim(), "2");
  assert.equal((await page.getByTestId("basket-total").innerText()).trim(), money(water.price * 2));
  await page.getByTestId(`basket-decrease-${water.variationId}`).click();
  assert.equal((await quantity.innerText()).trim(), "1");
  await page.screenshot({ path: path.join(output, "live-basket-wide.png") });
  await checkout.click();
  await page.getByText("Your order", { exact: true }).waitFor();
  // Backdrop-independent close uses the existing checkout header close control.
  await page.keyboard.press("Escape");
  // Reload clears draft state without any server write.
  await page.goto(`${origin}/kiosk-trial/app/`);
  await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
  await page.getByText("Soft Drinks", { exact: true }).first().click();
  await tile.click();
  await page.getByTestId(`basket-remove-${water.variationId}`).click();
  assert.equal(await page.getByTestId(`basket-line-${water.variationId}`).count(), 0);
  assert.equal((await page.getByTestId("basket-total").innerText()).trim(), "£0.00");
  assert.equal(await checkout.getAttribute("aria-disabled"), "true");
  await tile.click();
  await page.getByTestId(`basket-decrease-${water.variationId}`).click();
  assert.equal(await page.getByTestId(`basket-line-${water.variationId}`).count(), 0, "Minus at one removes line");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  const smallerTiles = await page.locator('[data-testid^="product-tile-"]').evaluateAll(nodes =>
    nodes.map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width }; }));
  const smallerRow = smallerTiles.filter(box => Math.abs(box.y - smallerTiles[0].y) < 2);
  assert.equal(smallerRow.length, 4, "Smaller landscape logical viewport also keeps four columns");
  const smallerBasket = await basket.boundingBox();
  assert(smallerRow.every(box => box.x + box.width <= smallerBasket.x + 2), "Smaller landscape basket remains on right");
  await page.screenshot({ path: path.join(output, "live-basket-landscape-1280.png") });
  await page.setViewportSize({ width: 800, height: 1080 });
  await page.waitForTimeout(400);
  const compactCheckout = await checkout.boundingBox();
  assert(compactCheckout.y >= 0 && compactCheckout.y + compactCheckout.height <= 1080, "Compact checkout visible");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
  await page.screenshot({ path: path.join(output, "live-basket-compact.png") });
  assert.deepEqual(errors, []);
  assert.deepEqual(unsafe, []);
  console.log("Passed: four-wide grid, right-hand basket, quantities, totals, remove, empty checkout, checkout modal and compact layout. No order submitted.");
} catch (error) {
  await page.screenshot({ path: path.join(output, "basket-browser-failure.png") }).catch(() => {});
  throw error;
} finally {
  await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  }).catch(() => {});
  await browser.close();
}
