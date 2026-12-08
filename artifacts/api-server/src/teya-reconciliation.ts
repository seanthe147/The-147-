import type { TeyaPaymentRequest } from "@workspace/db/schema";
import * as teya from "./teya";

export interface TeyaReconciliationDeps {
  getPaymentRequestRecord: (requestId: string) => Promise<TeyaPaymentRequest | null>;
  getPaymentRequestByAppOrderId: (appOrderId: number) => Promise<TeyaPaymentRequest | null>;
  updatePaymentRequestRecord: (
    requestId: string,
    patch: {
      status?: string;
      progressStatus?: string | null;
      statusReason?: string | null;
      gatewayPaymentId?: string | null;
      transactionId?: string | null;
      squareTenderPushed?: boolean;
      finishedAt?: Date | null;
    },
  ) => Promise<TeyaPaymentRequest | null>;
  fetchRemoteStatus: typeof teya.getPaymentRequest;
  awaitRemoteFinalStatus: typeof teya.awaitFinalStatus;
  getAppOrder: (id: number) => Promise<{
    id: number;
    status: string;
    squareOrderId: string | null;
    totalPence: number;
    ticketNumber: number | null;
    customerName: string | null;
    tableNote: string | null;
    customerId: number | null;
  } | null>;
  getCustomerSquareId?: (customerId: number) => Promise<string | undefined>;
  markAppOrderPaidAtCounter: (id: number) => Promise<boolean>;
  logOrderAction: (data: { orderId: number; staffUsername: string; action: string; reason?: string }) => Promise<void>;
  pushSquareCashTender: (
    squareOrderId: string,
    amountPence: number,
    idempotencyKey: string,
    squareCustomerId?: string,
  ) => Promise<void>;
  accrueKioskOrderRewards: (orderId: number) => Promise<void>;
  shouldPrintReceipt: () => Promise<boolean>;
  printReceipt: typeof teya.printReceipt;
}

export interface TeyaOutcomeSnapshot {
  status: string;
  progressStatus?: string | null;
  statusReason?: string | null;
  gatewayPaymentId?: string | null;
  transactionId?: string | null;
}

export function createTeyaReconciler(deps: TeyaReconciliationDeps) {
  async function finalizeOutcome(
    requestId: string,
    snapshot: TeyaOutcomeSnapshot,
  ): Promise<{ payment: TeyaPaymentRequest | null; orderPaid: boolean }> {
    const existing = await deps.getPaymentRequestRecord(requestId);
    if (!existing) {
      return { payment: null, orderPaid: false };
    }

    const terminal = teya.isTerminalTeyaStatus(snapshot.status);
    const updated = await deps.updatePaymentRequestRecord(requestId, {
      status: snapshot.status,
      progressStatus: snapshot.progressStatus ?? existing.progressStatus,
      statusReason: snapshot.statusReason ?? existing.statusReason,
      gatewayPaymentId: snapshot.gatewayPaymentId ?? existing.gatewayPaymentId,
      transactionId: snapshot.transactionId ?? existing.transactionId,
      ...(terminal && !existing.finishedAt ? { finishedAt: new Date() } : {}),
    });

    const record = updated ?? existing;

    // Staff-only test payments NEVER touch app_orders, Square, KDS, or Rewards.
    if (record.kind !== "kiosk" || !record.appOrderId) {
      return { payment: record, orderPaid: false };
    }

    if (snapshot.status !== "SUCCESSFUL") {
      return { payment: record, orderPaid: false };
    }

    const order = await deps.getAppOrder(record.appOrderId);
    if (!order) {
      return { payment: record, orderPaid: false };
    }

    const newlyPaid = await deps.markAppOrderPaidAtCounter(order.id);
    if (newlyPaid) {
      try {
        await deps.logOrderAction({
          orderId: order.id,
          staffUsername: "teya-terminal",
          action: "mark-paid-teya",
        });
      } catch {}
      console.log(`[KIOSK] Order #${order.id} marked paid via Teya (request ${requestId})`);
    }

    const orderPaid = newlyPaid || order.status === "paid" || order.status === "preparing" || order.status === "ready" || order.status === "delivered" || order.status === "collected";

    // Push Square CASH tender idempotently if not already pushed, then credit Rewards.
    if (!record.squareTenderPushed && order.squareOrderId && !order.squareOrderId.startsWith("TEST-")) {
      try {
        const squareCustomerId = order.customerId && deps.getCustomerSquareId
          ? await deps.getCustomerSquareId(order.customerId)
          : undefined;
        await deps.pushSquareCashTender(
          order.squareOrderId,
          order.totalPence,
          `kiosk-cash-tender-${order.id}-teya`,
          squareCustomerId,
        );
        await deps.updatePaymentRequestRecord(requestId, { squareTenderPushed: true });
        void deps.accrueKioskOrderRewards(order.id).catch((err: any) => {
          console.warn(`[KIOSK] Order #${order.id} Rewards accrual failed (non-fatal):`, err?.message || err);
        });
      } catch (err: any) {
        console.warn(`[KIOSK] Order #${order.id} — Square CASH tender push failed (non-fatal):`, err?.message || err);
      }
    }

    // Optional courtesy receipt print on first paid transition.
    if (newlyPaid) {
      try {
        if (await deps.shouldPrintReceipt()) {
          void deps.printReceipt({
            storeId: record.storeId,
            terminalId: record.terminalId,
            title: `The 147 — Ticket #${order.ticketNumber ?? order.id}`,
            lines: [
              `Order #${order.id}`,
              `Name: ${order.customerName || "Guest"}`,
              order.tableNote || "Counter",
              `Total: £${(order.totalPence / 100).toFixed(2)}`,
              "",
              "Thanks — please collect at the counter.",
            ],
            idempotencyKey: teya.buildIdempotencyKey(`kiosk-receipt-${order.id}`),
          });
        }
      } catch (err: any) {
        console.warn(`[KIOSK] Order #${order.id} receipt print attempt failed (non-fatal):`, err?.message || err);
      }
    }

    const latest = (await deps.getPaymentRequestRecord(requestId)) ?? record;
    return { payment: latest, orderPaid };
  }

  // Read-only reconciliation for a persisted Teya payment request.
  // Never creates a new payment request or charges a card again.
  async function reconcileByRequestId(requestId: string): Promise<{
    payment: TeyaPaymentRequest | null;
    orderPaid: boolean;
    recheckedRemote: boolean;
  }> {
    const existing = await deps.getPaymentRequestRecord(requestId);
    if (!existing) {
      return { payment: null, orderPaid: false, recheckedRemote: false };
    }

    // If already terminal and (for kiosk SUCCESSFUL) Square tender already pushed,
    // no remote call is needed — return the durable record as-is.
    if (teya.isTerminalTeyaStatus(existing.status)) {
      if (existing.kind === "kiosk" && existing.status === "SUCCESSFUL" && !existing.squareTenderPushed) {
        const res = await finalizeOutcome(requestId, {
          status: existing.status,
          progressStatus: existing.progressStatus,
          statusReason: existing.statusReason,
          gatewayPaymentId: existing.gatewayPaymentId,
          transactionId: existing.transactionId,
        });
        return { ...res, recheckedRemote: false };
      }
      const order = existing.appOrderId ? await deps.getAppOrder(existing.appOrderId) : null;
      return {
        payment: existing,
        orderPaid: !!order && order.status === "paid",
        recheckedRemote: false,
      };
    }

    // Unresolved — perform a single read-only status fetch from Teya.
    const remote = await deps.fetchRemoteStatus(requestId);
    const res = await finalizeOutcome(requestId, {
      status: remote.status,
      progressStatus: remote.progressStatus,
      statusReason: remote.statusReason,
      gatewayPaymentId: remote.gatewayPaymentId,
      transactionId: remote.transactionId,
    });
    return { ...res, recheckedRemote: true };
  }

  async function reconcileForKioskOrder(appOrderId: number, requestId?: string | null): Promise<void> {
    let targetId = requestId || null;
    if (!targetId) {
      const byOrder = await deps.getPaymentRequestByAppOrderId(appOrderId);
      targetId = byOrder?.requestId ?? null;
    }
    if (!targetId) return;
    await reconcileByRequestId(targetId);
  }

  // Starts the background SSE stream for an active Teya payment request,
  // persisting live progress updates and finalizing on terminal status.
  function observeInBackground(requestId: string, timeoutMs = 5 * 60_000): Promise<void> {
    return deps
      .awaitRemoteFinalStatus(requestId, {
        timeoutMs,
        onProgress: async (status, raw, progressStatus) => {
          try {
            await deps.updatePaymentRequestRecord(requestId, {
              status,
              progressStatus: progressStatus ?? (raw?.progress_status ? String(raw.progress_status) : undefined),
              statusReason: raw?.status_reason ? String(raw.status_reason) : undefined,
            });
          } catch (err: any) {
            console.warn(`[TEYA] Could not persist progress for ${requestId}:`, err?.message || err);
          }
        },
      })
      .then(async (final) => {
        await finalizeOutcome(requestId, {
          status: final.status,
          progressStatus: final.progressStatus,
          statusReason: final.statusReason,
          gatewayPaymentId: final.gatewayPaymentId,
          transactionId: final.transactionId,
        });
      })
      .catch((err: any) => {
        // Leave the durable row unresolved (non-terminal) so recovery or
        // staff recheck can reconcile read-only without double-charging.
        console.warn(`[TEYA] SSE listener ended before final status for ${requestId}:`, err?.message || err);
      });
  }

  return {
    finalizeOutcome,
    reconcileByRequestId,
    reconcileForKioskOrder,
    observeInBackground,
  };
}
