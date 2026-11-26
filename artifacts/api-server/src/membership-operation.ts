import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { membershipBillingOperations as operations, membershipBillingStates as states, membershipSubscriptions as subscriptions } from "@workspace/db/schema";
import { db } from "./storage";
import { logger } from "./lib/logger";
import { SquareError } from "./square";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function snapshot(tx: Tx, id: number) {
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.id, id));
  const [state] = await tx.select().from(states).where(eq(states.subscriptionId, id));
  // Ignore routine usage/receipt bookkeeping. Preserve financial decisions.
  return JSON.stringify({ customerId: sub?.customerId, planId: sub?.planId,
    squareCustomerId: sub?.squareCustomerId, squareSubscriptionId: sub?.squareSubscriptionId,
    status: sub?.status, source: sub?.source, prepaidUntilDate: sub?.prepaidUntilDate, state });
}
async function locked<T>(id: number, fn: (tx: Tx) => Promise<T>) {
  const started = Date.now();
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(14702, ${id})`);
    const acquired = Date.now();
    try { return await fn(tx); }
    finally { logger.info({ subscriptionId: id, waitMs: acquired - started, heldMs: Date.now() - acquired }, "Billing database lock timing"); }
  });
}

export async function billingOperation<T>(
  subscriptionId: number, intent: string,
  prepare: (tx: Tx) => Promise<(mutation: <R>(fn: () => Promise<R>) => Promise<R>, recovering: boolean) => Promise<(tx: Tx) => Promise<T>>>,
): Promise<T> {
  const id = randomUUID();
  const reservation = await locked(subscriptionId, async tx => {
    const [existing] = await tx.select().from(operations).where(eq(operations.subscriptionId, subscriptionId));
    const currentSnapshot = await snapshot(tx, subscriptionId);
    const recovering = !!existing && existing.phase !== "complete";
    if (recovering && (existing.intent !== intent || Date.now() - existing.updatedAt.getTime() < 60_000 ||
        existing.snapshot !== currentSnapshot)) {
      throw new Error("A billing operation is pending or needs reconciliation. Wait a minute and retry the same action; contact the club if it persists.");
    }
    if (existing?.intent === intent && existing.phase === "complete" && existing.snapshot === currentSnapshot)
      throw new Error("This billing change is already scheduled.");
    const perform = await prepare(tx);
    await tx.insert(operations).values({ subscriptionId, id, intent, phase: "reserved", snapshot: currentSnapshot })
      .onConflictDoUpdate({ target: operations.subscriptionId, set: {
        id, intent, phase: recovering ? existing.phase : "reserved", snapshot: currentSnapshot, result: null, updatedAt: new Date(),
      } });
    return { perform, snapshot: currentSnapshot, recovering: recovering && existing.phase !== "reserved" };
  });
  let mutationStarted = reservation.recovering;
  let mutationRejected = false;
  try {
    const finalize = await reservation.perform!(async fn => {
      if (reservation.recovering) throw new Error("Square has not confirmed the previous action. No duplicate request was sent; contact the club.");
      // Persist intent before contacting Square. No transaction remains open.
      await locked(subscriptionId, async tx => {
        const [owner] = await tx.select().from(operations).where(eq(operations.subscriptionId, subscriptionId));
        if (owner?.id !== id) throw new Error("A newer billing recovery owns this operation.");
        if (await snapshot(tx, subscriptionId) !== reservation.snapshot) throw new Error("Membership changed. Refresh before retrying.");
        await tx.update(operations).set({ phase: "remote_started", updatedAt: new Date() })
          .where(eq(operations.subscriptionId, subscriptionId));
      });
      mutationStarted = true;
      try { return await fn(); }
      catch (error) {
        mutationRejected = !reservation.recovering && error instanceof SquareError &&
          error.statusCode >= 400 && error.statusCode < 500 && ![408, 429].includes(error.statusCode);
        throw error;
      }
    }, reservation.recovering);
    return await locked(subscriptionId, async tx => {
      const [operation] = await tx.select().from(operations).where(eq(operations.subscriptionId, subscriptionId));
      if (operation?.id !== id || await snapshot(tx, subscriptionId) !== reservation.snapshot)
        throw new Error("Membership changed while Square was responding. Reconciliation is required.");
      const result = await finalize(tx);
      await tx.update(operations).set({ phase: "complete", result: result as any,
        snapshot: await snapshot(tx, subscriptionId), updatedAt: new Date() }).where(eq(operations.subscriptionId, subscriptionId));
      return result;
    });
  } catch (error) {
    // Before mutation, retry is safe. Afterwards keep the reservation durable,
    // including process crashes/timeouts: never infer that Square did nothing.
    if (!mutationStarted || mutationRejected) await db.delete(operations).where(eq(operations.id, id));
    else await db.update(operations).set({ phase: "needs_review", updatedAt: new Date() }).where(eq(operations.id, id));
    throw error;
  }
}
