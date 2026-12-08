import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import express from "express";
import { registerKioskCustomerRoute, resolveKioskCustomer } from "./kiosk-customer.ts";
import { accruePaidKioskRewards } from "./kiosk-loyalty.ts";
import { createTerminalCheckout, payOrderWithCashTender } from "./square.ts";

const qr = "147-0123456789abcdef0123456789abcdef0123";
const now = new Date("2026-12-07T20:00:00Z");
const plan = { name: "Blue", active: true, foodDrinkDiscount: 10, excludeWithDeals: true };
const member = { status: "active", source: "app", cancelledAt: null, currentPeriodEnd: "2026-12-31", plan };
const deps = (overrides = {}) => ({
  findTillReference: async reference => reference === qr ? { customerId: 42, squareCustomerId: "SQ_CUSTOMER_42" } : null,
  getCustomer: async () => ({ id: 42, email: "private@example.test", emailVerified: true, squareCustomerId: "SQ_CUSTOMER_42" }),
  verifySquareReference: async (reference, id) => reference === qr && id === "SQ_CUSTOMER_42",
  getMembership: async () => null,
  getGroupPlans: async () => [],
  getLoyalty: async () => null,
  ...overrides,
});

test("Rewards-only customer links to the exact customer with no invented member discount", async () => {
  const customer = await resolveKioskCustomer(qr, deps({ getLoyalty: async () => ({ accountId: "LOYALTY_42" }) }), now);
  assert.deepEqual(customer, {
    customerId: 42, squareCustomerId: "SQ_CUSTOMER_42", customerEmail: "private@example.test",
    discountPercent: 0, excludeWithDeals: false, loyaltyAccountId: "LOYALTY_42",
  });
});
test("an active member can link with zero discount and without Rewards enrollment", async () => {
  const customer = await resolveKioskCustomer(qr, deps({
    getMembership: async () => ({ ...member, plan: { ...plan, foodDrinkDiscount: 0 } }),
  }), now);
  assert.equal(customer.customerId, 42);
  assert.equal(customer.discountPercent, 0);
  assert.equal(customer.loyaltyAccountId, null);
});
test("active members receive only their current discount; Rewards remains separate", async () => {
  const customer = await resolveKioskCustomer(qr, deps({
    getMembership: async () => member, getLoyalty: async () => ({ accountId: "LOYALTY_42" }),
  }), now);
  assert.equal(customer.discountPercent, 10);
  assert.equal(customer.discountLabel, "Blue Member Discount");
  assert.equal(customer.excludeWithDeals, true);
  assert.equal(customer.loyaltyAccountId, "LOYALTY_42");
});
test("group-linked QR succeeds when customer.squareCustomerId is null while non-null mismatches still fail", async () => {
  const reasons = [];
  const resolved = await resolveKioskCustomer(qr, deps({
    getCustomer: async () => ({ id: 42, email: "private@example.test", emailVerified: true, squareCustomerId: null }),
    getGroupPlans: async () => [plan],
    onReject: reason => reasons.push(reason),
  }), now);
  assert.equal(resolved?.customerId, 42);
  assert.equal(resolved?.squareCustomerId, "SQ_CUSTOMER_42");
  assert.equal(resolved?.discountPercent, 10);
  assert.deepEqual(reasons, []);

  const rejected = await resolveKioskCustomer(qr, deps({
    getCustomer: async () => ({ id: 42, email: "private@example.test", emailVerified: true, squareCustomerId: "DIFFERENT" }),
    getGroupPlans: async () => [plan],
    onReject: reason => reasons.push(reason),
  }), now);
  assert.equal(rejected, null);
  assert.deepEqual(reasons, ["square_id_mismatch"]);
});

test("verified account alone and invalid QR mappings cannot grant check-in", async () => {
  assert.equal(await resolveKioskCustomer(qr, deps(), now), null);
  for (const override of [
    { verifySquareReference: async () => false },
    { getCustomer: async () => ({ id: 42, emailVerified: false, squareCustomerId: "SQ_CUSTOMER_42" }) },
    { getCustomer: async () => ({ id: 99, emailVerified: true, squareCustomerId: "SQ_CUSTOMER_42" }) },
    { getCustomer: async () => ({ id: 42, emailVerified: true, squareCustomerId: "DIFFERENT" }) },
    { getCustomer: async () => ({ id: 42, emailVerified: true, squareCustomerId: "SQ_CUSTOMER_42", expiresAt: "2026-12-01" }) },
  ]) {
    assert.equal(await resolveKioskCustomer(qr, deps({ getMembership: async () => member, ...override }), now), null);
  }
  for (const code of ["short", "https://qr.example/42", "147-unknown-reference", "a".repeat(65)]) {
    assert.equal(await resolveKioskCustomer(code, deps({ getMembership: async () => member }), now), null);
  }
});
test("expired, frozen, cancelled and inactive memberships cannot grant discounts to Rewards customers", async () => {
  for (const invalid of [
    { currentPeriodEnd: "2026-12-06" }, { status: "frozen" }, { cancelledAt: "2026-12-01" },
    { plan: null }, { plan: { ...plan, active: false } }, { source: "square_group_sync" },
  ]) {
    const customer = await resolveKioskCustomer(qr, deps({
      getMembership: async () => ({ ...member, ...invalid }), getLoyalty: async () => ({ accountId: "LOYALTY_42" }),
    }), now);
    assert.equal(customer.discountPercent, 0);
    assert.equal(customer.loyaltyAccountId, "LOYALTY_42");
  }
});
test("fresh mapped groups grant current benefits, never stale group subscription benefits", async () => {
  const customer = await resolveKioskCustomer(qr, deps({
    getMembership: async () => ({ ...member, source: "square_group_sync" }),
    getGroupPlans: async () => [{ ...plan, name: "Current", foodDrinkDiscount: 15 }],
  }), now);
  assert.equal(customer.discountPercent, 15);
  assert.equal(customer.discountLabel, "Current Member Discount");
  assert.equal(await resolveKioskCustomer(qr, deps({
    getMembership: async () => ({ ...member, source: "square_group_sync" }),
  }), now), null);
});
test("a UK calendar paid-through date remains valid through the venue day", async () => {
  const customer = await resolveKioskCustomer(qr, deps({
    getMembership: async () => ({ ...member, currentPeriodEnd: "2026-12-07" }),
  }), now);
  assert.equal(customer.discountPercent, 10);
});
test("provider failures and invalid benefits fail explicitly rather than guessing eligibility", async () => {
  for (const key of ["getMembership", "getGroupPlans", "getLoyalty", "verifySquareReference"]) {
    await assert.rejects(resolveKioskCustomer(qr, deps({
      getMembership: async () => member, [key]: async () => { throw new Error("Provider unavailable"); },
    }), now), /unavailable/);
  }
  await assert.rejects(resolveKioskCustomer(qr, deps({
    getMembership: async () => ({ ...member, plan: { ...plan, foodDrinkDiscount: 101 } }),
  }), now), /Invalid kiosk membership benefit/);
});

test("public lookup handles Rewards-only, rejection, errors and rate limits without returning identity", async t => {
  let limited = false, failure = false, eligible = true, calls = 0, warnings = 0;
  const app = express(); app.use(express.json());
  registerKioskCustomerRoute(app, {
    resolve: async reference => {
      calls++; if (failure) throw new Error("PRIVATE provider details");
      return eligible ? resolveKioskCustomer(reference, deps({ getLoyalty: async () => ({ accountId: "LOYALTY_42" }) }), now) : null;
    },
    rateLimited: () => limited, warn: () => warnings++,
  });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => server.close());
  const request = reference => fetch(`http://127.0.0.1:${server.address().port}/api/orders/kiosk-customer`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ reference, customerId: 99, discountPercent: 100 }),
  });
  let response = await request(qr);
  assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { eligible: true, discountPercent: 0, loyaltyEligible: true });
  const previousCalls = calls;
  assert.equal((await request("bad")).status, 400); assert.equal(calls, previousCalls);
  limited = true; assert.equal((await request(qr)).status, 429); assert.equal(calls, previousCalls);
  limited = false; eligible = false; assert.equal((await request(qr)).status, 404);
  failure = true; response = await request(qr); assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /PRIVATE/); assert.equal(warnings, 1);
});

const paidOrder = { id: 77, status: "paid", paymentMethod: "counter", customerId: 42, squareOrderId: "SQ_ORDER_77" };
test("only confirmed paid, linked kiosk orders can accrue points, using Square's order rules", async () => {
  const calls = [];
  const dependencies = {
    resolveAccount: async customerId => { assert.equal(customerId, 42); return "LOYALTY_42"; },
    accumulate: async (...args) => calls.push(args),
  };
  for (const order of [null, { ...paidOrder, status: "pending" }, { ...paidOrder, status: "cancelled" },
    { ...paidOrder, paymentMethod: "online" }, { ...paidOrder, customerId: null }, { ...paidOrder, squareOrderId: null }]) {
    assert.equal(await accruePaidKioskRewards(order, dependencies), false);
  }
  assert.equal(calls.length, 0);
  assert.equal(await accruePaidKioskRewards(paidOrder, dependencies), true);
  assert.deepEqual(calls, [["LOYALTY_42", "SQ_ORDER_77", "order-loyalty-77"]]);
  assert.equal(await accruePaidKioskRewards(paidOrder, { ...dependencies, resolveAccount: async () => null }), false);
  assert.equal(calls.length, 1);
});
test("repeated completion paths and points-only retries retain the same idempotency key", async () => {
  const awards = new Map(); let calls = 0;
  const dependencies = {
    resolveAccount: async () => "LOYALTY_42",
    accumulate: async (account, order, key) => { calls++; awards.set(key, { account, order }); },
  };
  await Promise.all([accruePaidKioskRewards(paidOrder, dependencies), accruePaidKioskRewards(paidOrder, dependencies)]);
  assert.equal(calls, 2); assert.equal(awards.size, 1);
  await assert.rejects(accruePaidKioskRewards(paidOrder, {
    ...dependencies, accumulate: async () => { throw new Error("lost credit reply"); },
  }), /lost credit reply/);
  await accruePaidKioskRewards({ ...paidOrder, status: "preparing" }, dependencies);
  assert.equal(awards.size, 1);
});
test("checkout revalidates the QR and persists server identity before payment handoff", () => {
  const routes = readFileSync(new URL("./routes/routes.ts", import.meta.url), "utf8");
  const checkout = routes.slice(routes.indexOf('app.post("/api/orders/kiosk-checkout"'), routes.indexOf('// ── Staff: mark a kiosk'));
  assert.match(checkout, /resolveKioskCustomer\(memberReference, kioskCustomerDependencies\)/);
  assert.match(checkout, /customerId: kioskCustomer\?\.customerId/);
  assert.match(checkout, /customerEmail: kioskCustomer\?\.customerEmail/);
  assert.match(checkout, /\.\.\.recoveryResult, terminalCheckoutPushed, terminalProvider/);
  assert.match(checkout, /kioskCustomer\?\.squareCustomerId/);
  assert(checkout.indexOf("resolveKioskCustomer(") < checkout.indexOf("creating_order"));
  assert(checkout.indexOf("storage.createAppOrder(") < checkout.indexOf("teya.createPaymentRequest("));
  assert.match(checkout, /storage\.createTeyaPaymentRequest\([\s\S]*teyaReconciler\.observeInBackground\(/);
  const teyaReconciliation = readFileSync(new URL("./teya-reconciliation.ts", import.meta.url), "utf8");
  assert.match(teyaReconciliation, /snapshot\.status !== "SUCCESSFUL"[\s\S]*pushSquareCashTender[\s\S]*accrueKioskOrderRewards/);
  assert.match(routes, /pushSquareCashTender:[\s\S]*square\.payOrderWithCashTender/);
  assert.match(routes, /if \(appOrder\?\.paymentMethod === "counter" && appOrder\.customerId\)/);
  assert.match(routes, /if \(full\?\.state === "COMPLETED"\)/);
  assert.match(checkout, /orderId: squareOrderId, customerId: kioskCustomer\.squareCustomerId/);
});
test("Square Terminal receives both the existing order and exact customer; guest requests are unchanged", async t => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    requests.push({ body: JSON.parse(options.body), version: options.headers["Square-Version"] });
    return Response.json({ checkout: { id: "CHECKOUT_FIXTURE", status: "PENDING" } });
  });
  const request = { deviceId: "DEVICE_FIXTURE", amountPence: 1900, referenceId: "77", note: "Fixture", idempotencyKey: "same-key" };
  await createTerminalCheckout({ ...request, orderId: "SQ_ORDER_77", customerId: "SQ_CUSTOMER_42" });
  await createTerminalCheckout(request);
  assert.equal(requests[0].body.checkout.order_id, "SQ_ORDER_77");
  assert.equal(requests[0].body.checkout.customer_id, "SQ_CUSTOMER_42");
  assert.equal(requests[0].body.idempotency_key, "same-key");
  assert.equal(requests[0].version, "2026-11-18");
  assert.equal(requests[1].body.checkout.order_id, undefined);
  assert.equal(requests[1].body.checkout.customer_id, undefined);
  assert.equal(requests[1].version, "2024-01-18");
  assert.deepEqual(requests[0].body.checkout.amount_money, requests[1].body.checkout.amount_money);
});
test("confirmed Teya tender reconciliation attaches the same customer without another card charge", async t => {
  let request;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    request = JSON.parse(options.body);
    return Response.json({ payment: { id: "EXTERNAL_TENDER_FIXTURE" } });
  });
  await payOrderWithCashTender("SQ_ORDER_77", 1900, "existing-tender-key", "SQ_CUSTOMER_42");
  assert.equal(request.customer_id, "SQ_CUSTOMER_42");
  assert.equal(request.order_id, "SQ_ORDER_77");
  assert.equal(request.source_id, "CASH");
  assert.equal(request.idempotency_key, "existing-tender-key");
  assert.deepEqual(request.amount_money, { amount: 1900, currency: "GBP" });
});
