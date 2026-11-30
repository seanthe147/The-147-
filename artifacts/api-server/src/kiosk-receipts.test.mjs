import { test } from "node:test";
import assert from "node:assert/strict";
import { mayReadKioskReceipt, kioskPaymentState, buildKioskReceipt, registerKioskReceiptRoute } from "./kiosk-receipts.ts";
import express from "express";
import { once } from "node:events";

const now = Date.parse("2026-11-30T20:00:00Z");
const token = "a".repeat(64);
const order = {
  id: 147, ticketNumber: 12, confirmationToken: token, createdAt: new Date(now),
  paymentMethod: "counter", status: "pending", totalPence: 600, tableNote: "Table 3",
};
test("receipt access requires the exact order-scoped token, kiosk origin, and recent age", () => {
  assert(mayReadKioskReceipt(order, token, now));
  for (const bad of [null, "", "b".repeat(64), "a".repeat(65), 147]) {
    assert.equal(mayReadKioskReceipt(order, bad, now), false);
  }
  for (const changed of [{ paymentMethod: "online" }, { ticketNumber: null }, { confirmationToken: null }]) {
    assert.equal(mayReadKioskReceipt({ ...order, ...changed }, token, now), false);
  }
  assert.equal(mayReadKioskReceipt(order, token, now + 2 * 60 * 60 * 1000 + 1), false);
  assert.equal(mayReadKioskReceipt(order, token, now - 1), false);
  assert.equal(mayReadKioskReceipt(null, token, now), false);
});
test("terminal submission and unknown order states never count as paid", () => {
  for (const state of ["pending", "COMPLETED", "terminal-pushed", "", "unknown"]) assert.equal(kioskPaymentState(state), "pending");
  for (const state of ["paid", "preparing", "ready", "delivered", "collected", "completed"]) assert.equal(kioskPaymentState(state), "paid");
  for (const state of ["cancelled", "refunded", "expired"]) assert.equal(kioskPaymentState(state), "cancelled");
});
const squareOrder = {
  total_money: { amount: 600, currency: "GBP" },
  line_items: [{ name: "Asahi", variation_name: "Pint", quantity: "1",
    total_money: { amount: 600, currency: "GBP" }, modifiers: [{ name: "Lime" }] }],
};
test("receipt uses provider lines and total, never local cart prices or personal details", () => {
  const receipt = buildKioskReceipt({ ...order, itemsJson: '[{"name":"Forged","price":1}]', customerName: "Private" }, squareOrder);
  assert.equal(receipt.totalPence, 600);
  assert.equal(receipt.lines[0].name, "Asahi — Pint");
  assert.deepEqual(receipt.lines[0].modifiers, ["Lime"]);
  assert(!JSON.stringify(receipt).includes("Private"));
  assert(!JSON.stringify(receipt).includes("Forged"));
  assert(!JSON.stringify(receipt).includes(token));
  for (const bad of [null, {}, { ...squareOrder, total_money: { amount: 1, currency: "GBP" } },
    { ...squareOrder, total_money: { amount: 600, currency: "USD" } },
    { ...squareOrder, line_items: [] }]) assert.throws(() => buildKioskReceipt(order, bad));
});

test("receipt HTTP endpoint denies guesses and pending/failed payments and returns only paid receipts", async t => {
  const current = { ...order, createdAt: new Date(), squareOrderId: "square-order" };
  let squareReads = 0;
  let providerResult = squareOrder;
  let limit = false;
  let refundDuringRead = false;
  const app = express();
  app.use(express.json());
  registerKioskReceiptRoute(app, {
    getOrder: async id => id === current.id ? current : null,
    getSquareOrder: async () => {
      squareReads++;
      if (refundDuringRead) current.status = "refunded";
      return providerResult;
    },
    rateLimited: () => limit, warn: () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const request = data => fetch(`http://127.0.0.1:${server.address().port}/api/orders/kiosk-receipt`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data ?? { orderId: current.id, receiptToken: token }),
  });
  assert.equal((await request({ orderId: current.id, receiptToken: "b".repeat(64) })).status, 404);
  assert.equal((await request({ orderId: current.id + 1, receiptToken: token })).status, 404);
  assert.equal((await request({ orderId: current.id })).status, 400);
  let response = await request();
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "pending" });
  assert.equal(squareReads, 0);
  current.status = "paid";
  response = await request();
  const paid = await response.json();
  assert.equal(paid.status, "paid");
  assert.equal(paid.receipt.totalPence, 600);
  providerResult = null;
  assert.equal((await request()).status, 503);
  current.status = "cancelled";
  assert.deepEqual(await (await request()).json(), { status: "cancelled" });
  current.status = "paid";
  providerResult = squareOrder;
  refundDuringRead = true;
  assert.deepEqual(await (await request()).json(), { status: "cancelled" });
  limit = true;
  assert.equal((await request()).status, 429);
});
