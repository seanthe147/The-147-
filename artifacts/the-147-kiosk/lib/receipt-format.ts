import type { KioskReceipt } from "@workspace/api-client-react";

const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
const pounds = (pence: number) => {
  if (!Number.isSafeInteger(pence) || pence < 0) throw new Error("Invalid receipt amount");
  return `£${(pence / 100).toFixed(2)}`;
};

export function formatReceipt(receipt: KioskReceipt, copy = false): string {
  if (!receipt.lines?.length || !Number.isSafeInteger(receipt.orderId)) throw new Error("Receipt is incomplete");
  const date = new Date(receipt.createdAt);
  if (!Number.isFinite(date.getTime())) throw new Error("Receipt date is invalid");
  const stamp = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true,
  }).format(date);
  const lines = [
    "THE 147 BRADFORD", "Snooker · Bar · Restaurant",
    ...(receipt.simulated ? ["*** TEST RECEIPT ***", "NOT A PAYMENT RECEIPT", "NO REAL ORDER OR PAYMENT"] : ["PAYMENT RECEIPT"]),
    ...(copy ? ["*** REPRINT / COPY ***"] : []),
    `Order ${receipt.ticketNumber}`, clean(receipt.table), stamp,
    "--------------------------------",
    ...receipt.lines.flatMap(line => [
      `${clean(line.quantity)} x ${clean(line.name)}`,
      ...line.modifiers.map(modifier => `  + ${clean(modifier)}`),
      `  ${pounds(line.totalPence)}`,
    ]),
    "--------------------------------",
    `TOTAL ${pounds(receipt.totalPence)}`,
    receipt.simulated ? "SIMULATED - NOT CHARGED" : "PAYMENT CONFIRMED",
    `Reference ${receipt.orderId}`, "Thank you for visiting The 147",
  ];
  // Item totals can include tax/discounts; the authoritative total is printed as
  // returned by Square. Do not invent VAT rates or use client cart totals.
  return lines.filter(line => line !== "").join("\n") + "\n";
}
