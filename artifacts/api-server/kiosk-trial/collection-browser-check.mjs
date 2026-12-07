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
const page = await browser.newPage();
const errors = [];
const unsafe = [];
page.on("pageerror", error => errors.push(error.message));
await page.route("**/*", route => {
  const url = new URL(route.request().url());
  if (url.pathname.includes("/api/") && !url.pathname.startsWith("/kiosk-trial/api/")) {
    unsafe.push(url.pathname); return route.abort();
  }
  return route.continue();
});
const activate = locator => locator.evaluate(node => node.click());
try {
  assert.equal((await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  })).status(), 200);
  const menuResponse = await page.request.get(`${origin}/kiosk-trial/api/menu`);
  assert.equal(menuResponse.status(), 200);
  const menu = await menuResponse.json();
  const water = menu.find(c => c.name === "Soft Drinks")?.items.find(i => i.name === "Bottled Water" && !i.soldOut);
  assert(water);
  const startDetails = async width => {
    await page.setViewportSize({ width, height: 1080 });
    await page.goto(`${origin}/kiosk-trial/app/`);
    await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
    await activate(page.getByText("Soft Drinks", { exact: true }).first());
    await page.getByTestId(`product-tile-${water.id}`).click({ force: true });
    await activate(page.getByTestId("kiosk-checkout-open"));
    await activate(page.getByText("Continue", { exact: true }).last());
    await page.getByPlaceholder("First name").fill("Trial Collection");
  };
  const enterTable = async () => {
    if (await page.getByTestId("table-key-1").count()) {
      await activate(page.getByTestId("table-key-1"));
      await activate(page.getByTestId("table-key-2"));
    } else await page.getByPlaceholder("e.g. 12").fill("12");
  };
  const submit = async () => {
    const pending = page.waitForResponse(response =>
      response.url().endsWith("/kiosk-trial/api/orders/kiosk-checkout") && response.request().method() === "POST");
    await activate(page.getByText("Pay by card", { exact: true }));
    const response = await pending;
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["x-kiosk-trial"], "simulation-only");
    return { request: response.request().postDataJSON(), order: await response.json() };
  };
  for (const width of [1920, 1280, 800]) {
    await startDetails(width);
    const pay = page.getByText("Pay by card", { exact: true });
    assert.equal(await pay.locator("..").getAttribute("aria-disabled"), "true");
    await activate(page.getByTestId("fulfilment-collect"));
    assert.notEqual(await pay.locator("..").getAttribute("aria-disabled"), "true", "Collect needs no table number");
    await activate(page.getByTestId("fulfilment-table"));
    assert.equal(await pay.locator("..").getAttribute("aria-disabled"), "true", "Switching back requires a table");
    // Enter a table then switch to Collect: a stale number must not leak into the order.
    await enterTable();
    await activate(page.getByTestId("fulfilment-collect"));
    await page.getByTestId("collection-instructions").waitFor();
    assert.equal(await page.getByTestId("table-key-1").count(), 0);
    assert.equal(await page.getByPlaceholder("e.g. 12").count(), 0);
    assert.notEqual(await pay.locator("..").getAttribute("aria-disabled"), "true");
    if (width === 1920) {
      await activate(page.getByTestId("member-check-in"));
      await activate(page.getByTestId("trial-member-qr"));
      await page.getByText("Test member accepted · 10% simulated discount", { exact: true }).waitFor();
    }
    await page.screenshot({ path: path.join(output, `collection-choice-${width}.png`) });
    const { request, order } = await submit();
    assert.equal(request.fulfilment, "collect");
    assert.equal(request.tableNumber, undefined);
    assert.equal(order.tableNote, "COLLECT");
    assert.equal(order.receipt.table, "COLLECT");
    assert.equal(order.simulated, true);
    if (width === 1920) assert.equal(order.memberDiscountApplied, true);
    await page.getByTestId("collection-confirmation").waitFor();
    await page.screenshot({ path: path.join(output, `collection-confirmation-${width}.png`) });
    await activate(page.getByText("Done", { exact: true }));
    await page.getByText("Tap to Start Your Order", { exact: true }).waitFor();
  }
  await startDetails(1920);
  await enterTable();
  const { request, order } = await submit();
  assert.equal(request.fulfilment, "table");
  assert.equal(request.tableNumber, "12");
  assert.equal(order.tableNote, "Table 12");
  await page.getByText("Test order received", { exact: true }).waitFor();
  assert.equal(await page.getByTestId("collection-confirmation").count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(unsafe, []);
  console.log("Passed: Collect at 1920/1280/800, no table required or leaked, member discount, COLLECT receipt/confirmation, and unchanged table checkout. All orders simulated.");
} catch (error) {
  await page.screenshot({ path: path.join(output, "collection-browser-failure.png") }).catch(() => {});
  throw error;
} finally {
  await page.request.post(`${origin}/kiosk-trial/api/control`, {
    data: { scenario: "normal", provider: "square", reset: true },
  }).catch(() => {});
  await browser.close();
}
