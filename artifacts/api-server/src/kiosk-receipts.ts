import { timingSafeEqual } from "node:crypto";
import type { Express, Request } from "express";

type ReceiptOrder = {
  id: number; ticketNumber: number | null; confirmationToken: string | null;
  createdAt: Date; paymentMethod: string; status: string;
  tableNote: string | null; totalPence: number; squareOrderId?: string | null;
  itemsJson?: string | null;
};

export function mayReadKioskReceipt(order: ReceiptOrder | null, token: unknown, now = Date.now()): order is ReceiptOrder {
  if (!order || order.paymentMethod !== "counter" || order.ticketNumber == null ||
      typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      !order.confirmationToken || !/^[a-f0-9]{64}$/.test(order.confirmationToken)) return false;
  const age = now - new Date(order.createdAt).getTime();
  return Number.isFinite(age) && age >= 0 && age <= 2 * 60 * 60 * 1000 &&
    timingSafeEqual(Buffer.from(token), Buffer.from(order.confirmationToken));
}

export function kioskPaymentState(status: string): "pending" | "paid" | "cancelled" {
  if (["paid", "preparing", "ready", "delivered", "collected", "completed"].includes(status)) return "paid";
  if (["cancelled", "refunded", "expired"].includes(status)) return "cancelled";
  return "pending";
}

function money(value: unknown): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Invalid receipt amount");
  return amount;
}

// Only Square's stored order may supply receipt lines/prices. The local kiosk
// cart is untrusted, and the local itemsJson currently includes client prices.
export function buildKioskReceipt(order: ReceiptOrder, squareOrder: any) {
  if (!squareOrder || squareOrder.total_money?.currency !== "GBP" ||
      money(squareOrder.total_money?.amount) !== order.totalPence ||
      !Array.isArray(squareOrder.line_items) || squareOrder.line_items.length === 0) {
    throw new Error("Authoritative receipt is unavailable");
  }
  return {
    orderId: order.id, ticketNumber: order.ticketNumber!,
    createdAt: new Date(order.createdAt).toISOString(),
    table: order.tableNote ?? "", totalPence: order.totalPence, simulated: false,
    lines: squareOrder.line_items.map((line: any) => {
      if (typeof line.name !== "string" || !/^\d+(\.\d+)?$/.test(String(line.quantity)) ||
          line.total_money?.currency !== "GBP") throw new Error("Invalid receipt line");
      return {
        name: [line.name, line.variation_name].filter(Boolean).join(" — ").slice(0, 240),
        quantity: String(line.quantity),
        totalPence: money(line.total_money.amount),
        modifiers: (line.modifiers ?? []).map((modifier: any) => String(modifier.name ?? "").slice(0, 120)),
      };
    }),
  };
}

export function buildTestKioskReceipt(order: ReceiptOrder) {
  let rawItems: any[] = [];
  try {
    const parsed = order.itemsJson ? JSON.parse(order.itemsJson) : [];
    if (Array.isArray(parsed)) rawItems = parsed;
  } catch {
    rawItems = [];
  }
  const lines = rawItems.map((item: any) => {
    const qty = Math.max(1, Math.min(99, Number(item?.quantity ?? 1) | 0));
    const unitPence = Math.max(0, Number(item?.price ?? 0) | 0);
    return {
      name: String(item?.name ?? "Test item").slice(0, 240),
      quantity: String(qty),
      totalPence: unitPence * qty,
      modifiers: Array.isArray(item?.modifiers) ? item.modifiers.map((m: any) => String(m ?? "").slice(0, 120)) : [],
    };
  });
  return {
    orderId: order.id,
    ticketNumber: order.ticketNumber!,
    createdAt: new Date(order.createdAt).toISOString(),
    table: order.tableNote ?? "",
    totalPence: order.totalPence,
    simulated: true,
    lines: lines.length > 0 ? lines : [{ name: "Test order", quantity: "1", totalPence: order.totalPence, modifiers: [] }],
  };
}

export function registerKioskReceiptRoute(app: Express, dependencies: {
  getOrder: (id: number) => Promise<ReceiptOrder | null>;
  getSquareOrder: (id: string) => Promise<unknown>;
  rateLimited: (request: Request) => boolean;
  warn: () => void;
}) {
  app.post("/api/orders/kiosk-receipt", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (dependencies.rateLimited(req)) {
      res.status(429).json({ message: "Please wait before checking again" }); return;
    }
    const { orderId, receiptToken } = req.body ?? {};
    if (!Number.isSafeInteger(orderId) || orderId < 1 || typeof receiptToken !== "string" ||
        !/^[a-f0-9]{64}$/.test(receiptToken)) {
      res.status(400).json({ message: "Invalid receipt request" }); return;
    }
    try {
      const order = await dependencies.getOrder(orderId);
      if (!mayReadKioskReceipt(order, receiptToken)) {
        res.status(404).json({ message: "Receipt not available" }); return;
      }
      const status = kioskPaymentState(order.status);
      if (status !== "paid") { res.json({ status }); return; }
      if (!order.squareOrderId) {
        res.status(503).json({ message: "Paid receipt is not ready. Please ask staff." }); return;
      }
      if (order.squareOrderId.startsWith("TEST-KIOSK-")) {
        res.json({ status: "paid", receipt: buildTestKioskReceipt(order) });
        return;
      }
      const squareOrder = await dependencies.getSquareOrder(order.squareOrderId);
      const receipt = buildKioskReceipt(order, squareOrder);
      // A refund/cancellation may have arrived during the provider read.
      const fresh = await dependencies.getOrder(orderId);
      if (!fresh || kioskPaymentState(fresh.status) !== "paid") {
        res.json({ status: fresh ? kioskPaymentState(fresh.status) : "cancelled" }); return;
      }
      res.json({ status: "paid", receipt });
    } catch {
      dependencies.warn();
      res.status(503).json({ message: "Receipt temporarily unavailable. Please ask staff; do not pay again." });
    }
  });
}
