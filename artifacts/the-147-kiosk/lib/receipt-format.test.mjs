import { test } from "node:test";
import assert from "node:assert/strict";
import { formatReceipt } from "./receipt-format.ts";

const receipt = {
  orderId: 147, ticketNumber: 12, createdAt: "2026-06-01T11:00:00Z",
  table: "Table 3", totalPence: 550, simulated: false,
  lines: [{ name: "Asahi\u001b@ — Pint", quantity: "1", totalPence: 550, modifiers: ["Lime"] }],
};
test("receipt shows UK currency, London time, modifiers and confirmed payment", () => {
  const output = formatReceipt(receipt);
  for (const text of ["THE 147 BRADFORD", "£5.50", "01/06/2026", "12:00 pm", "Table 3", "+ Lime", "PAYMENT CONFIRMED"]) {
    assert(output.includes(text), text);
  }
  assert(!output.includes("\u001b"));
  assert(!output.includes("REPRINT"));
  assert(formatReceipt(receipt, true).includes("REPRINT / COPY"));
});
test("test receipts cannot be mistaken for payment receipts", () => {
  const output = formatReceipt({ ...receipt, simulated: true });
  for (const text of ["TEST RECEIPT", "NOT A PAYMENT RECEIPT", "NO REAL ORDER OR PAYMENT", "SIMULATED - NOT CHARGED"]) assert(output.includes(text));
  assert(!output.includes("PAYMENT CONFIRMED"));
  assert.throws(() => formatReceipt({ ...receipt, totalPence: -1 }));
  assert.throws(() => formatReceipt({ ...receipt, lines: [] }));
});
