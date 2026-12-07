import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrialServer } from "./server.mjs";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createLiveMenuLoader, LIVE_MENU_URL } from "./live-menu.mjs";
import { createOpeningHoursLoader } from "./opening-hours.mjs";

test("shared hours read only the configured public endpoint and reject invalid schedules", async () => {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    .map(day => ({ day, hours: "Closed" }));
  const load = createOpeningHoursLoader("https://workspace.example/api/opening-hours", {
    fetchHours: async (url, options) => {
      assert.equal(url, "https://workspace.example/api/opening-hours");
      assert.equal(options.method, "GET");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, undefined);
      return { ok: true, json: async () => ({ days, privateField: "not returned" }) };
    },
  });
  assert.deepEqual(await load(), { days });
  const invalid = createOpeningHoursLoader("https://workspace.example/api/opening-hours", {
    fetchHours: async () => ({ ok: true, json: async () => ({ days: days.slice(0, 1) }) }),
  });
  await assert.rejects(invalid(), /invalid/);
  const unavailable = createOpeningHoursLoader("https://workspace.example/api/opening-hours", {
    fetchHours: async () => ({ ok: false }),
  });
  await assert.rejects(unavailable(), /unavailable/);
  assert.throws(() => createOpeningHoursLoader("https://workspace.example/api/staff/opening-hours"), /public/);
});

test("live menu reads are fixed, cached and filtered; failures never fall back", async () => {
  let calls = 0;
  let clock = 0;
  let failed = false;
  const loader = createLiveMenuLoader({
    now: () => clock,
    fetchMenu: async (url, options) => {
      calls++;
      assert.equal(url, LIVE_MENU_URL);
      assert.equal(options.method, "GET");
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.equal(options.body, undefined);
      assert.equal(options.headers.Authorization, undefined);
      return { ok: !failed, json: async () => [
        { id: "visible", name: "Drinks", items: [
          { name: "Real drink", variationId: "real-drink", price: 375 },
          { name: "Hidden", variationId: "hidden", price: 100, kioskHidden: true },
        ] },
        { id: "hidden-category", name: "Hidden category", kioskHidden: true, items: [] },
      ] };
    },
  });
  const [first, second] = await Promise.all([loader(), loader()]);
  assert.equal(calls, 1);
  assert.deepEqual(first, second);
  assert.equal(first.length, 1);
  assert.equal(first[0].items.length, 1);
  await loader();
  assert.equal(calls, 1);
  clock = 60_001;
  failed = true;
  await assert.rejects(loader(), /unavailable/);
  failed = false;
  assert.equal((await loader())[0].items[0].name, "Real drink");
  const malformed = createLiveMenuLoader({ fetchMenu: async () => ({ ok: true, json: async () => ({ error: true }) }) });
  await assert.rejects(malformed(), /invalid/);
});

test("trial opening-hours route is isolated, marked and fails closed", async (t) => {
  const days = [{ day: "Monday", hours: "Closed" }];
  const server = createTrialServer({ loadOpeningHours: async () => ({ days }) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/kiosk-trial/api`;

  const response = await fetch(`${base}/opening-hours`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Kiosk-Trial"), "simulation-only");
  assert.deepEqual(await response.json(), { days });

  const failing = createTrialServer({ loadOpeningHours: async () => { throw new Error("unavailable"); } });
  failing.listen(0, "127.0.0.1");
  await once(failing, "listening");
  t.after(() => new Promise(resolve => failing.close(resolve)));
  const failedResponse = await fetch(`http://127.0.0.1:${failing.address().port}/kiosk-trial/api/opening-hours`);
  assert.equal(failedResponse.status, 503);
  assert.equal((await failedResponse.json()).message, "Opening hours are unavailable in this trial.");
});

test("live catalogue checkout remains simulated, repriced and fails closed on menu errors", async t => {
  let failed = false;
  const server = createTrialServer({
    menuSource: "live",
    loadMenu: async () => {
      if (failed) throw Error("unavailable");
      return [{ id: "real-category", name: "Drinks", isKitchen: false, items: [
        { id: "real-item", name: "Real drink", variationId: "real-drink", price: 375,
          modifiers: [{ options: [{ id: "real-extra", name: "Extra", price: 25 }] }] },
      ] }];
    },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.destroyTrialConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/kiosk-trial/api`;
  const cart = { customerName: "Test guest", tableNumber: "12", items: [
    { variationId: "real-drink", quantity: 2, price: 1, modifiers: [{ catalogObjectId: "real-extra", price: 0 }] },
  ] };
  const checkout = async () => {
    const attempt = await (await fetch(`${base}/orders/kiosk-attempt`, { method: "POST" })).json();
    return fetch(`${base}/orders/kiosk-checkout`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...cart, ...attempt }),
    });
  };
  const identity = await (await fetch(`${base}/healthz`)).json();
  assert.equal(identity.menuSource, "live");
  assert.equal(identity.livePayments, false);
  assert.equal((await (await fetch(`${base}/menu`)).json())[0].items[0].name, "Real drink");
  const result = await (await checkout()).json();
  assert.equal(result.simulated, true);
  assert.equal(result.totalPence, 800);
  failed = true;
  assert.equal((await fetch(`${base}/menu`)).status, 503);
  assert.equal((await checkout()).status, 503);
  assert.equal((await (await fetch(`${base}/healthz`)).json()).orderCount, 1);
});

test("complete isolated kiosk API scenarios without real integrations", async t => {
  const server = createTrialServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/kiosk-trial/api`;
  t.after(() => { server.destroyTrialConnections(); server.close(); });
  const request = async (route, data) => {
    if (route === "/orders/kiosk-checkout" && !Object.hasOwn(data, "attemptToken")) {
      const init = await request("/orders/kiosk-attempt", {});
      if (!init.ok) return init;
      data = { ...data, ...await init.json() };
    }
    return fetch(`${base}${route}`, {
      method: data ? "POST" : "GET",
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
    });
  };
  const set = async (scenario, provider = "square", reset = false) => {
    const res = await request("/control", { scenario, provider, reset });
    assert.equal(res.status, 200);
  };
  const cart = {
    customerName: "Test Guest", tableNumber: "12",
    items: [{ variationId: "trial-burger-regular", quantity: 2, price: 1, modifiers: [{ catalogObjectId: "trial-cheese", price: 1 }] }],
  };
  await t.test("server identifies itself and supplies synthetic menus", async () => {
    const coldMenu = await fetch(`${base.replace("/api", "")}/app/menu`, { redirect: "manual" });
    assert.equal(coldMenu.status, 302);
    assert.equal(coldMenu.headers.get("location"), "/kiosk-trial/app/");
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
      assert.equal(order.receipt.simulated, true);
      assert.equal(order.receipt.totalPence, 1900);
      assert.equal(order.receipt.lines[0].totalPence, 1900);
      assert.equal(order.receipt.lines[0].name, "Test burger");
      assert(!JSON.stringify(order.receipt).includes(cart.customerName));
    }
  });
  await t.test("collection omits tables, keeps its receipt label and preserves member discounts", async () => {
    await set("normal");
    const { tableNumber, ...collection } = cart;
    for (const table of [undefined, "99"]) {
      const res = await request("/orders/kiosk-checkout", {
        ...collection, fulfilment: "collect", ...(table ? { tableNumber: table } : {}),
        memberReference: "147-TRIAL-MEMBER-123456",
      });
      assert.equal(res.status, 200);
      const order = await res.json();
      assert.equal(order.fulfilment, "collect");
      assert.equal(order.tableNote, "COLLECT");
      assert.equal(order.receipt.table, "COLLECT");
      assert.equal(order.totalPence, 1710);
      assert.equal(order.simulated, true);
    }
    const table = await (await request("/orders/kiosk-checkout", cart)).json();
    assert.equal(table.fulfilment, "table");
    assert.equal(table.tableNote, "Table 12");
    assert.equal(table.receipt.table, "Table 12");
    for (const mode of ["delivery", "", null]) {
      assert.equal((await request("/orders/kiosk-checkout", { ...cart, fulfilment: mode })).status, 400);
    }
    assert.equal((await request("/orders/kiosk-checkout", collection)).status, 400);
    await set("ordering-paused");
    assert.equal((await request("/orders/kiosk-checkout", { ...collection, fulfilment: "collect" })).status, 503);
    await set("terminal-offline");
    assert.equal((await request("/orders/kiosk-checkout", { ...collection, fulfilment: "collect" })).status, 503);
    await set("normal");
  });
  await t.test("lost replies and ambiguous payments recover one attempt without another order", async () => {
    for (const scenario of ["lost-checkout-reply", "terminal-ambiguous", "payment-pending"]) {
      await set(scenario);
      const { attemptToken } = await (await request("/orders/kiosk-attempt", {})).json();
      const before = (await (await request("/healthz")).json()).orderCount;
      const submission = { ...cart, attemptToken };
      if (scenario === "lost-checkout-reply") await assert.rejects(request("/orders/kiosk-checkout", submission));
      else {
        const response = await request("/orders/kiosk-checkout", submission);
        assert.equal(response.status, scenario === "terminal-ambiguous" ? 202 : 200);
      }
      let recovered = await (await request("/orders/kiosk-recovery", { attemptToken })).json();
      assert.equal(recovered.paymentStatus, "pending");
      assert(recovered.checkout.appOrderId);
      assert.equal(recovered.checkout.receipt, undefined, "No paid test receipt while pending");
      assert.equal((await request("/orders/kiosk-attempt/close", { attemptToken })).status, 409);
      assert.equal((await request("/orders/kiosk-checkout", submission)).status, scenario === "terminal-ambiguous" ? 202 : 200);
      assert.equal((await (await request("/healthz")).json()).orderCount, before + 1);
      await set("normal");
      recovered = await (await request("/orders/kiosk-recovery", { attemptToken })).json();
      assert.equal(recovered.paymentStatus, "paid");
      assert.equal(recovered.checkout.receipt.simulated, true);
      assert.equal((await (await request("/healthz")).json()).orderCount, before + 1);
    }
    const beforeRejected = (await (await request("/healthz")).json()).orderCount;
    // Send the old installed APK's actual payload, bypassing this test helper's
    // automatic reservation. Never weaken protection to accommodate old APKs.
    const legacy = await fetch(`${base}/orders/kiosk-checkout`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cart),
    });
    assert.equal(legacy.status, 428);
    assert.match((await legacy.json()).message, /needs an update/);
    const expired = await request("/orders/kiosk-checkout", { ...cart, attemptToken: "a".repeat(64) });
    assert.equal(expired.status, 428);
    assert.match((await expired.json()).message, /record is no longer available/);
    assert.equal((await (await request("/healthz")).json()).orderCount, beforeRejected);
    assert.equal((await request("/orders/kiosk-checkout", { ...cart, attemptToken: null })).status, 428);
  });
  await t.test("customer linking supports simulated Rewards-only QR without real points or a member discount", async () => {
    const reference = "147-TRIAL-REWARDS-123456";
    const lookup = await request("/orders/kiosk-customer", { reference });
    assert.equal(lookup.status, 200);
    assert.deepEqual(await lookup.json(), { eligible: true, discountPercent: 0, loyaltyEligible: true, simulated: true });
    const order = await (await request("/orders/kiosk-checkout", { ...cart, memberReference: reference })).json();
    assert.equal(order.simulated, true);
    assert.equal(order.customerLinked, true);
    assert.equal(order.loyaltyEligible, true);
    assert.equal(order.memberDiscountApplied, false);
    assert.equal(order.memberDiscountEligible, false);
    assert.equal(order.totalPence, 1900);
    assert.doesNotMatch(JSON.stringify(order), /147-TRIAL|squareCustomerId|loyaltyAccountId|customerEmail/);
    assert.equal((await request("/orders/kiosk-customer", { reference: "147-real-customer-reference" })).status, 404);
    const guest = await (await request("/orders/kiosk-checkout", cart)).json();
    assert.equal(guest.customerLinked, false);
    assert.equal(guest.loyaltyEligible, false);
  });
  await t.test("recovery preserves the original simulated customer and rejects QR reassignment", async () => {
    const { attemptToken } = await (await request("/orders/kiosk-attempt", {})).json();
    const submission = { ...cart, attemptToken, memberReference: "147-TRIAL-MEMBER-123456" };
    const result = await (await request("/orders/kiosk-checkout", submission)).json();
    assert.equal(result.customerLinked, true);
    assert.equal(result.loyaltyEligible, false);
    const switched = await request("/orders/kiosk-checkout", { ...submission, memberReference: "147-TRIAL-REWARDS-123456" });
    assert.equal(switched.status, 409);
    const recovered = await (await request("/orders/kiosk-recovery", { attemptToken })).json();
    assert.equal(recovered.checkout.appOrderId, result.appOrderId);
    assert.equal(recovered.checkout.memberDiscountPercent, 10);
    assert.equal(recovered.checkout.loyaltyEligible, false);
  });
  await t.test("member QR discount is simulated and never accepts arbitrary references", async () => {
    const lookup = await request("/orders/kiosk-member-discount", { reference: "147-TRIAL-MEMBER-123456" });
    assert.equal(lookup.status, 200);
    assert.deepEqual(await lookup.json(), { eligible: true, discountPercent: 10, simulated: true });
    const denied = await request("/orders/kiosk-member-discount", { reference: "147-someone-elses-code" });
    assert.equal(denied.status, 404);
    const order = await (await request("/orders/kiosk-checkout", {
      ...cart, memberReference: "147-TRIAL-MEMBER-123456",
    })).json();
    assert.equal(order.simulated, true);
    assert.equal(order.livePayments, undefined);
    assert.equal(order.memberDiscountPercent, 10);
    assert.equal(order.memberDiscountApplied, true);
    assert.equal(order.totalPence, 1710);
    assert.equal(order.receipt.totalPence, 1710);
    assert.equal((await request("/orders/kiosk-checkout", {
      ...cart, memberReference: "147-unverified-code",
    })).status, 409);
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
