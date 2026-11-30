import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrialServer } from "./server.mjs";
import { once } from "node:events";
import { readFile } from "node:fs/promises";

test("complete isolated kiosk API scenarios without real integrations", async t => {
  const server = createTrialServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/kiosk-trial/api`;
  t.after(() => { server.destroyTrialConnections(); server.close(); });
  const request = (route, data) => fetch(`${base}${route}`, {
    method: data ? "POST" : "GET",
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const set = async (scenario, provider = "square", reset = false) => {
    const res = await request("/control", { scenario, provider, reset });
    assert.equal(res.status, 200);
  };
  const cart = {
    customerName: "Test Guest", tableNumber: "12",
    items: [{ variationId: "trial-burger-regular", quantity: 2, price: 1, modifiers: [{ catalogObjectId: "trial-cheese", price: 1 }] }],
  };
  await t.test("server identifies itself and supplies synthetic menus", async () => {
    const res = await request("/healthz");
    assert.equal(res.headers.get("X-Kiosk-Trial"), "simulation-only");
    const identity = await res.json();
    assert.equal(identity.simulated, true);
    assert.equal(identity.livePayments, false);
    const menu = await (await request("/menu")).json();
    assert.equal(menu.length, 2);
    assert(menu[0].items.some(i => i.soldOut));
    assert.equal(menu[1].items.filter(i => i.id === "trial-cola").length, 2);
  });
  await t.test("both terminal simulations return success without trusting client prices", async () => {
    for (const provider of ["square", "teya"]) {
      await set("normal", provider);
      const res = await request("/orders/kiosk-checkout", cart);
      assert.equal(res.status, 200);
      const order = await res.json();
      assert.equal(order.simulated, true);
      assert.equal(order.totalPence, 1900);
      assert.equal(order.terminalProvider, provider);
      assert.equal(order.terminalCheckoutPushed, true);
    }
  });
  await t.test("closed categories reject old cart items and paused ordering rejects everything", async () => {
    await set("kitchen-closed");
    let res = await request("/orders/kiosk-checkout", cart);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).kitchenClosed, true);
    await set("bar-closed");
    res = await request("/orders/kiosk-checkout", { ...cart, items: [{ variationId: "trial-water-regular", quantity: 1 }] });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).barClosed, true);
    await set("ordering-paused");
    assert.equal((await (await request("/ordering-status")).json()).enabled, false);
    assert.equal((await request("/orders/kiosk-checkout", cart)).status, 503);
  });
  await t.test("terminal failure and server failure never create even simulated orders", async () => {
    await set("terminal-offline");
    const before = (await (await request("/healthz")).json()).orderCount;
    const res = await request("/orders/kiosk-checkout", cart);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).terminalUnavailable, true);
    await set("server-error");
    assert.equal((await request("/menu")).status, 503);
    assert.equal((await (await request("/healthz")).json()).orderCount, before);
  });
  await t.test("timeout leaves health/control available for recovery", async () => {
    await set("timeout");
    await assert.rejects(fetch(`${base}/menu`, { signal: AbortSignal.timeout(80) }));
    assert.equal((await request("/healthz")).status, 200);
    await set("normal");
    assert.equal((await request("/menu")).status, 200);
  });
  await t.test("prize code can be used once and reset, but only in simulation", async () => {
    assert.equal((await request("/kiosk/redeem-prize-code", { code: "TRIAL147" })).status, 200);
    assert.equal((await request("/kiosk/redeem-prize-code", { code: "TRIAL147" })).status, 404);
    await set("normal", "square", true);
    assert.equal((await request("/kiosk/redeem-prize-code", { code: "TRIAL147" })).status, 200);
  });
  await t.test("invalid products, quantities and modifiers are rejected", async () => {
    for (const item of [
      { variationId: "live-product", quantity: 1 },
      { variationId: "trial-sold-out-regular", quantity: 1 },
      { variationId: "trial-burger-regular", quantity: 0 },
      { variationId: "trial-burger-regular", quantity: 1, modifiers: [{ catalogObjectId: "not-real" }] },
    ]) assert.equal((await request("/orders/kiosk-checkout", { ...cart, items: [item] })).status, 400);
  });
  await t.test("unknown and unprefixed routes cannot forward to the real API", async () => {
    assert.equal((await request("/not-a-route")).status, 404);
    assert.equal((await fetch(`${base.replace("/kiosk-trial/api", "")}/api/menu`)).status, 404);
    const source = await readFile(new URL("./server.mjs", import.meta.url), "utf8");
    assert(!/from ["'].*(?:storage|square|teya|db|routes)/.test(source));
    assert(!source.includes("fetch("));
    const launcher = await readFile(new URL("./start.mjs", import.meta.url), "utf8");
    assert(!launcher.includes("...process.env"));
  });
});
