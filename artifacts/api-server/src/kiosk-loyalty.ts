import { kioskPaymentState } from "./kiosk-receipts";

/** Retry points only, never payment. All completion paths share Square's key. */
export async function accruePaidKioskRewards(order: {
  id: number;
  status: string;
  paymentMethod: string;
  customerId: number | null;
  squareOrderId: string | null;
} | null | undefined, deps: {
  resolveAccount(customerId: number): Promise<string | null>;
  accumulate(accountId: string, squareOrderId: string, idempotencyKey: string): Promise<unknown>;
}): Promise<boolean> {
  if (!order || order.paymentMethod !== "counter" || !order.customerId ||
      !order.squareOrderId || kioskPaymentState(order.status) !== "paid") return false;
  const accountId = await deps.resolveAccount(order.customerId);
  if (!accountId) return false;
  await deps.accumulate(accountId, order.squareOrderId, `order-loyalty-${order.id}`);
  return true;
}
