import { test } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import { membershipSubscriptions as subs, membershipBillingOperations as operations } from "@workspace/db/schema";
import { db } from "./storage";
import { billingOperation } from "./membership-operation";

test("billing reservations release locks during network waits, block duplicates and reconcile ambiguity without resending", async () => {
  if (process.env.MEMBERSHIP_BILLING_ISOLATED_TEST !== "yes") throw new Error("Isolated runner required");
  const [sub] = await db.insert(subs).values({ customerId: -901, planId: -901, status: "active" }).returning();
  try {
    let release!: () => void, started!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    let sends = 0;
    const run = billingOperation(sub.id, "cancel", async () => async mutate => {
      await mutate(async () => { sends++; started(); await waiting; });
      return async () => ({ ok: true });
    });
    await entered;
    try {
      const lock = await db.transaction(tx => tx.execute(sql`select pg_try_advisory_xact_lock(14702, ${sub.id}) as acquired`));
      assert.equal((lock.rows[0] as any).acquired, true);
      await assert.rejects(billingOperation(sub.id, "change", async () => async () => async () => ({})), /pending/);
    } finally { release(); }
    assert.deepEqual(await run, { ok: true });
    assert.equal(sends, 1);
    await assert.rejects(billingOperation(sub.id, "cancel", async () => async () => async () => ({})), /already scheduled/);

    await assert.rejects(billingOperation(sub.id, "reverse", async () => async mutate => {
      await mutate(async () => { sends++; throw new Error("response lost after provider committed"); });
      return async () => ({ ok: true });
    }), /response lost/);
    let [op] = await db.select().from(operations).where(eq(operations.subscriptionId, sub.id));
    assert.equal(op.phase, "needs_review");
    await db.update(operations).set({ updatedAt: new Date(Date.now() - 61_000) }).where(eq(operations.subscriptionId, sub.id));
    const recovered = await billingOperation(sub.id, "reverse", async () => async (_mutate, recovering) => {
      assert.equal(recovering, true);
      // A read-only provider check confirms the earlier action succeeded.
      return async () => ({ recovered: true });
    });
    assert.deepEqual(recovered, { recovered: true });
    assert.equal(sends, 2, "recovery must not send another mutation");

    await assert.rejects(billingOperation(sub.id, "interleaved", async () => async mutate => {
      await mutate(async () => {
        await db.update(subs).set({ status: "paused" }).where(eq(subs.id, sub.id));
      });
      return async () => { throw new Error("stale finalizer must not run"); };
    }), /Reconciliation is required/);
    [op] = await db.select().from(operations).where(eq(operations.subscriptionId, sub.id));
    assert.equal(op.phase, "needs_review");
  } finally { await db.delete(subs).where(eq(subs.id, sub.id)); }
});
