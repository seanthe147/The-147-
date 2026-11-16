import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inArray } from "drizzle-orm";
import { customers, membershipSubscriptions, membershipPlans } from "@workspace/db/schema";
import { db, storage } from "./storage";
import { membershipDirectoryPage } from "./membership-directory-page";

test("membership directory bounds encrypted candidates and preserves pagination, filters and aggregate totals", async () => {
  if (process.env.MEMBERSHIP_BILLING_ISOLATED_TEST !== "yes") throw new Error("Isolated test runner required");
  const ids: number[] = [], customerIds: number[] = [];
  const tag = randomUUID();
  const plan = await storage.createMembershipPlan({ name: "Directory fixture", tier: `fixture-${tag}`, priceMonthly: 700 });
  const baseline = await storage.getMembershipStats();
  try {
    for (let n = 0; n < 105; n++) {
      const customer = await storage.createCustomer(`${tag}-${n}@example.invalid`, `Directory ${n}`, null, "!fixture");
      customerIds.push(customer.id);
      const sub = await storage.createMembershipSubscription({
        customerId: customer.id, planId: plan.id, source: n === 0 ? "complimentary" : "app",
        status: n === 1 ? "cancelled" : "active",
      });
      ids.push(sub.id);
    }
    const first = await membershipDirectoryPage({ plan: plan.id });
    assert.equal(first.items.length, 100);
    assert.equal(first.nextCursor, ids[5]);
    assert.ok(!JSON.stringify(first).includes("passwordHash"));
    assert.equal(first.items[0].customer?.name, "Directory 104");
    const second = await membershipDirectoryPage({ plan: plan.id, cursor: first.nextCursor! });
    assert.equal(second.items.length, 5);
    assert.equal(second.nextCursor, null);
    assert.equal(new Set([...first.items, ...second.items].map(s => s.id)).size, 105);
    const missed = await membershipDirectoryPage({ plan: plan.id, q: `${tag}-0@` });
    assert.equal(missed.items.length, 0);
    assert.ok(missed.nextCursor, "empty search pages must still advance");
    const found = await membershipDirectoryPage({ plan: plan.id, q: `${tag}-0@`, cursor: missed.nextCursor! });
    assert.equal(found.items[0].id, ids[0]);
    const cancelled = await membershipDirectoryPage({ plan: plan.id, status: "cancelled" });
    assert.deepEqual(cancelled.items.map(s => s.id), [ids[1]]);
    const stats = await storage.getMembershipStats();
    assert.equal(stats.total - baseline.total, 105);
    assert.equal(stats.mrr - baseline.mrr, 103 * 700);
    const originalSelect = db.select.bind(db);
    let queries = 0;
    Object.defineProperty(db, "select", { configurable: true, value: (...args: Parameters<typeof db.select>) => {
      queries++;
      return originalSelect(...args);
    } });
    try {
      await storage.getMembershipSubscriptions();
      assert.equal(queries, 1, "directory enrichment must not fan out by subscription");
      queries = 0;
      await storage.getMembershipStats();
      assert.equal(queries, 1, "totals must use one aggregate query");
      queries = 0;
      await membershipDirectoryPage({ plan: plan.id });
      assert.equal(queries, 1, "a bounded page must use one joined query");
    } finally {
      Object.defineProperty(db, "select", { configurable: true, value: originalSelect });
    }
  } finally {
    if (ids.length) await db.delete(membershipSubscriptions).where(inArray(membershipSubscriptions.id, ids));
    if (customerIds.length) await db.delete(customers).where(inArray(customers.id, customerIds));
    await db.delete(membershipPlans).where(inArray(membershipPlans.id, [plan.id]));
  }
});
