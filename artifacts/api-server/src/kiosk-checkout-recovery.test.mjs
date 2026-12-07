import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { registerKioskCheckoutRecovery } from "./kiosk-checkout-recovery.ts";

function memoryStore() {
  const rows = new Map();
  return {
    rows,
    async create(tokenHash) { rows.set(tokenHash, { tokenHash, state: "ready", phase: "ready", requestHash: null, result: null, createdAt: new Date(), updatedAt: new Date() }); },
    async read(key) { return rows.get(key); },
    async reserve(key, requestHash) {
      const row = rows.get(key);
      if (!row || row.state !== "ready") return false;
      Object.assign(row, { state: "processing", phase: "validating", requestHash });
      return true;
    },
    async update(key, patch) { Object.assign(rows.get(key), patch); },
    async close(key) {
      const row = rows.get(key);
      if (!row || !["ready", "rejected", "closed"].includes(row.state)) return false;
      row.state = "closed"; return true;
    },
  };
}
async function fixture(t, store = memoryStore()) {
  const app = express();
  app.use(express.json());
  const data = { orders: 0, payments: 0, paymentStatus: "pending", mode: "normal", release: null };
  const recovery = registerKioskCheckoutRecovery(app, {
    store, getOrder: async () => ({ status: data.paymentStatus }),
    limited: () => false, warn: () => {},
  });
  app.post("/api/orders/kiosk-checkout", recovery.guard, async (req, res) => {
    if (data.mode === "reject") { res.status(400).json({ message: "Invalid basket" }); return; }
    await recovery.stage(res, "creating_order");
    data.orders++;
    const result = { appOrderId: 42, ticketNumber: 12, receiptToken: "r".repeat(64), terminalCheckoutPushed: true };
    await recovery.bindOrder(res, result);
    await recovery.stage(res, "requesting_payment");
    data.payments++;
    if (data.mode === "wait") await new Promise(resolve => { data.release = resolve; });
    if (data.mode === "ambiguous") { res.status(500).json({ message: "Provider response lost" }); return; }
    if (data.mode === "lost-reply") req.socket.destroy();
    res.json(result);
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const post = async (route, body = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders/${route}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, value: await response.json() };
  };
  const token = async () => (await post("kiosk-attempt")).value.attemptToken;
  return { data, post, token, store };
}
const payload = attemptToken => ({ attemptToken, customerName: "Fixture Guest", fulfilment: "collect", items: [{ variationId: "fixture", quantity: 1 }] });

test("single-use reservation prevents concurrent and changed-payload financial requests", async t => {
  const { data, post, token, store } = await fixture(t);
  const attemptToken = await token();
  assert.match(attemptToken, /^[a-f0-9]{64}$/);
  assert(!store.rows.has(attemptToken), "Only token hashes are persisted");
  data.mode = "wait";
  const first = post("kiosk-checkout", payload(attemptToken));
  while (!data.release) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal((await post("kiosk-checkout", payload(attemptToken))).status, 202);
  assert.equal((await post("kiosk-attempt/close", { attemptToken })).status, 409);
  assert.equal(data.orders, 1); assert.equal(data.payments, 1);
  data.release();
  assert.equal((await first).status, 200);
  assert.equal((await post("kiosk-checkout", payload(attemptToken))).value.appOrderId, 42);
  assert.equal((await post("kiosk-checkout", { ...payload(attemptToken), customerName: "Changed" })).status, 409);
  const recovered = await post("kiosk-recovery", { attemptToken });
  assert.equal(recovered.value.state, "accepted");
  assert.equal(recovered.value.checkout.appOrderId, 42);
  assert.equal(data.orders, 1); assert.equal(data.payments, 1);
});
test("losing the HTTP reply preserves the result for read-only recovery and server restart", async t => {
  const first = await fixture(t);
  const attemptToken = await first.token();
  first.data.mode = "lost-reply";
  await assert.rejects(first.post("kiosk-checkout", payload(attemptToken)));
  await new Promise(resolve => setTimeout(resolve, 20));
  const restarted = await fixture(t, first.store);
  const recovered = await restarted.post("kiosk-recovery", { attemptToken });
  assert.equal(recovered.value.state, "accepted");
  assert.equal(recovered.value.checkout.appOrderId, 42);
  assert.equal((await restarted.post("kiosk-checkout", payload(attemptToken))).value.appOrderId, 42);
  assert.equal(first.data.payments, 1); assert.equal(restarted.data.payments, 0);
});
test("ambiguous terminal outcome is not cancelled, closed or charged again", async t => {
  const { data, post, token } = await fixture(t);
  const attemptToken = await token();
  data.mode = "ambiguous";
  assert.equal((await post("kiosk-checkout", payload(attemptToken))).status, 202);
  assert.equal((await post("kiosk-recovery", { attemptToken })).value.state, "uncertain");
  assert.equal((await post("kiosk-attempt/close", { attemptToken })).status, 409);
  assert.equal((await post("kiosk-checkout", payload(attemptToken))).status, 202);
  data.paymentStatus = "paid";
  const recovered = await post("kiosk-recovery", { attemptToken });
  assert.equal(recovered.value.paymentStatus, "paid");
  assert.equal(recovered.value.checkout.appOrderId, 42);
  assert.equal(data.payments, 1);
});
test("only unused and pre-provider rejected attempts can be closed; old clients fail safely", async t => {
  const { data, post, token } = await fixture(t);
  assert.equal((await post("kiosk-checkout", payload(undefined))).status, 428);
  assert.equal((await post("kiosk-recovery", { attemptToken: "0".repeat(64) })).status, 404);
  assert.equal((await post("kiosk-recovery", { attemptToken: "invalid" })).status, 400);
  for (const rejected of [false, true]) {
    const attemptToken = await token();
    if (rejected) {
      data.mode = "reject";
      assert.equal((await post("kiosk-checkout", payload(attemptToken))).status, 400);
    }
    assert.equal((await post("kiosk-attempt/close", { attemptToken })).value.closed, true);
    assert.equal((await post("kiosk-checkout", payload(attemptToken))).status, 202);
  }
  assert.equal(data.orders, 0); assert.equal(data.payments, 0);
});
test("durable-store failures prevent any order/payment call", async t => {
  const store = memoryStore();
  store.reserve = async () => { throw new Error("database unavailable"); };
  const { post, data } = await fixture(t, store);
  assert.equal((await post("kiosk-checkout", payload("0".repeat(64)))).status, 503);
  assert.equal(data.orders, 0); assert.equal(data.payments, 0);
});
