// Browser regression only. Does not prove Android 9 or native crash resolution.
// All API requests go to an in-process, synthetic, credential-free trial server.
import { chromium } from "playwright";
import { once } from "node:events";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createTrialServer } from "./server.mjs";
import { menu } from "./menu.mjs";

if (!process.env.REPLIT_DEV_DOMAIN) throw new Error("Development workspace only");
const origin = `https://${process.env.REPLIT_DEV_DOMAIN}`;
const output = fileURLToPath(new URL("../../../generated-artifacts/kiosk-options-results/", import.meta.url));
mkdirSync(output, { recursive: true });
const fixture = structuredClone(menu);
fixture[0].items.push({
  ...structuredClone(fixture[0].items[1]),
  id: "trial-fourth", variationId: "trial-fourth-regular", name: "Fourth test product",
  is18Plus: true,
});
const extras = fixture[0].items[0].modifiers[0];
extras.options.push(...Array.from({ length: 18 }, (_, i) => ({
  id: `trial-extra-${i}`, name: `Test extra ${i + 1}`, price: 10,
})));
fixture[1].items[0].modifiers = [structuredClone(extras)];
const server = createTrialServer({ loadMenu: async () => fixture });
server.listen(0, "127.0.0.1");
await once(server, "listening");
const testOrigin = `http://127.0.0.1:${server.address().port}`;
const libs = [
  ...(process.env.NIX_LDFLAGS?.match(/(?:^|\s)-L(\S+)/g) ?? []).map(s => s.trim().slice(2)),
  ...readdirSync("/nix/store").filter(s => /-(?:mesa|mesa-libgbm|alsa-lib)-/.test(s)).map(s => `/nix/store/${s}/lib`),
];
let browser;
const errors = [], requests = [], results = [];
try {
  browser = await chromium.launch({
    headless: true,
    env: { ...process.env, LD_LIBRARY_PATH: [...libs, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") },
  });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 960, height: 540 }, { width: 800, height: 480 }]) {
    const page = await browser.newPage({ viewport });
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith("/kiosk-trial/api/")) {
        const data = request.postDataJSON();
        requests.push({ path: url.pathname, method: request.method(), data });
        const response = await fetch(`${testOrigin}${url.pathname}`, {
          method: request.method(),
          headers: data ? { "Content-Type": "application/json" } : {},
          body: data ? JSON.stringify(data) : undefined,
        });
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: await response.text(),
        });
      }
      if (url.pathname.includes("/api/")) {
        errors.push(`Unexpected API request: ${url.pathname}`);
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(`${origin}/kiosk-trial/app/`);
    // The welcome prompt deliberately pulses continuously.
    await page.getByText("Tap to Start Your Order", { exact: true }).click({ force: true });
    await page.getByTestId("product-tile-trial-burger").waitFor();
    const basket = page.getByTestId("kiosk-basket");
    const gridBox = await page.getByTestId("kiosk-product-grid").boundingBox();
    const basketBox = await basket.boundingBox();
    assert(basketBox.x >= gridBox.x + gridBox.width - 1, `Basket isn't on the right at ${viewport.width}`);
    assert(Math.abs(basketBox.y - gridBox.y) <= 1, "Basket must start beside the grid, not underneath it");
    const tileBoxes = await Promise.all(fixture[0].items.map(item => page.getByTestId(`product-tile-${item.id}`).boundingBox()));
    assert(tileBoxes.every(box => Math.abs(box.y - tileBoxes[0].y) <= 1), "Four products must share the first row");
    assert(tileBoxes.every(box => box.x + box.width <= basketBox.x + 1), "Products overlap the basket");
    await page.getByText("Test burger", { exact: true }).click();
    const scroll = page.getByTestId("options-scroll");
    const bounds = await scroll.boundingBox();
    assert(bounds && bounds.height > 70, `Options collapsed at ${viewport.width}x${viewport.height}`);
    await page.getByTestId("modifier-option-trial-cheese").click();
    // Scroll to a choice which starts outside the viewport and select it.
    await page.getByTestId("modifier-option-trial-extra-17").scrollIntoViewIfNeeded();
    await page.getByTestId("modifier-option-trial-extra-17").click();
    await page.screenshot({ path: path.join(output, `modifiers-${viewport.width}.png`) });
    await page.getByTestId("modifier-add").click();
    await page.getByTestId("options-sheet").waitFor({ state: "hidden" });
    const increase = basket.locator('[data-testid^="basket-increase-"]').first();
    const decrease = basket.locator('[data-testid^="basket-decrease-"]').first();
    await increase.click();
    assert.equal(await basket.locator('[data-testid^="basket-quantity-"]').first().textContent(), "2");
    await decrease.click();
    await page.getByTestId("product-tile-trial-chips").click();
    const remove = basket.getByRole("button", { name: "Remove Test chips from basket", exact: true });
    const removeBox = await remove.boundingBox();
    assert(removeBox.x + removeBox.width <= basketBox.x + basketBox.width, "Remove control overflows basket");
    await remove.click();
    assert.equal(await basket.locator('[data-testid^="basket-line-"]').count(), 1);
    await page.screenshot({ path: path.join(output, `right-basket-${viewport.width}.png`) });
    await page.getByText("Test drinks", { exact: true }).click();
    await page.getByText("Test cola", { exact: true }).click();
    assert((await scroll.boundingBox()).height > 70, "Sizes collapsed");
    await page.getByTestId("size-option-trial-cola-half").click();
    await page.getByTestId("modifier-option-trial-onions").click();
    await page.getByTestId("size-modifier-add").click();
    // Repeated mounting and cancellation must not keep old selections/listeners.
    for (let i = 0; i < 3; i++) {
      await page.getByText("Test cola", { exact: true }).click();
      await page.getByTestId("options-backdrop").click({ position: { x: 5, y: 5 } });
    }
    results.push(`Right-hand basket, four columns, quantity/removal, modifiers and repeated open/close passed at ${viewport.width}x${viewport.height}`);

    if (viewport.width === 1280) {
      // The current source must reserve first and send that same token. Neither
      // the browser nor test runner is allowed to fill a missing checkout token.
      await page.getByTestId("kiosk-checkout-open").click();
      await page.getByText("Continue", { exact: true }).click();
      await page.getByPlaceholder("First name").fill("Test Guest");
      await page.getByTestId("fulfilment-collect").click();
      await page.getByTestId("protected-pay-submit").click();
      await page.getByText("Test order received", { exact: true }).waitFor({ timeout: 15000 });
      const reservationIndex = requests.findIndex(r => r.path.endsWith("/orders/kiosk-attempt"));
      const checkoutIndex = requests.findIndex(r => r.path.endsWith("/orders/kiosk-checkout"));
      assert(reservationIndex >= 0 && checkoutIndex > reservationIndex);
      assert.match(requests[checkoutIndex].data.attemptToken, /^[a-f0-9]{64}$/);
      assert.equal(requests.filter(r => r.path.endsWith("/orders/kiosk-checkout")).length, 1);
      results.push("Protected simulated checkout reserves first and submits one token-bearing request");
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  writeFileSync(path.join(output, "results.json"), JSON.stringify({
    scope: "Browser only; all API traffic redirected to isolated synthetic server",
    results, errors, nativeCrashVerified: false,
  }, null, 2));
  console.info(results.join("\n"));
} finally {
  if (browser) await browser.close();
  server.destroyTrialConnections();
  await new Promise(resolve => server.close(resolve));
}
