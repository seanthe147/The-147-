import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import { registerKioskMemberDiscountRoute, resolveKioskMemberDiscount } from "./kiosk-member-discount.ts";

const reference = "147-0123456789abcdef0123456789abcdef0123";
const now = new Date("2026-11-30T20:00:00Z");
const activeMembership = {
  status: "active", cancelledAt: null, currentPeriodEnd: "2026-12-31T00:00:00Z",
  source: "app", plan: { name: "Blue", active: true, foodDrinkDiscount: 10, excludeWithDeals: true },
};
function dependencies(overrides = {}) {
  const calls = { sync: 0 };
  return {
    calls,
    findTillReference: async code => code === reference ? { customerId: 42, squareCustomerId: "SQ_CUSTOMER_42" } : null,
    getCustomer: async () => ({
      email: "member@example.test", emailVerified: true, squareCustomerId: "SQ_CUSTOMER_42",
      expiresAt: null, name: "Private Member",
    }),
    getMembership: async () => activeMembership,
    verifySquareReference: async (code, id) => code === reference && id === "SQ_CUSTOMER_42",
    syncMembership: async () => { calls.sync++; },
    ...overrides,
  };
}

test("only an exact linked, verified Square QR with an active discounted membership qualifies", async () => {
  const deps = dependencies();
  const member = await resolveKioskMemberDiscount(reference, deps, now);
  assert.deepEqual(member, {
    customerId: 42, squareCustomerId: "SQ_CUSTOMER_42",
    discountPercent: 10, discountLabel: "Blue Member Discount", excludeWithDeals: true,
  });
  assert.equal(await resolveKioskMemberDiscount("147-some-other-code", deps, now), null);
  assert.equal(await resolveKioskMemberDiscount("not-a-qr", deps, now), null);
  assert.equal(deps.calls.sync, 0);
});

test("refuses stale links, expired accounts and missing or invalid membership entitlements", async () => {
  const invalidCases = [
    { verifySquareReference: async () => false },
    { getCustomer: async () => ({ email: "x", emailVerified: false, squareCustomerId: "SQ_CUSTOMER_42" }) },
    { getCustomer: async () => ({ email: "x", emailVerified: true, squareCustomerId: "OTHER" }) },
    { getCustomer: async () => ({ email: "x", emailVerified: true, squareCustomerId: "SQ_CUSTOMER_42", expiresAt: "2026-11-01T00:00:00Z" }) },
    { getMembership: async () => ({ ...activeMembership, status: "frozen" }) },
    { getMembership: async () => ({ ...activeMembership, cancelledAt: "2026-11-01T00:00:00Z" }) },
    { getMembership: async () => ({ ...activeMembership, currentPeriodEnd: "2026-11-29T00:00:00Z" }) },
    { getMembership: async () => ({ ...activeMembership, plan: null }) },
    { getMembership: async () => ({ ...activeMembership, plan: { ...activeMembership.plan, foodDrinkDiscount: 0 } }) },
    { getMembership: async () => ({ ...activeMembership, plan: { ...activeMembership.plan, foodDrinkDiscount: 101 } }) },
  ];
  for (const override of invalidCases) {
    assert.equal(await resolveKioskMemberDiscount(reference, dependencies(override), now), null);
  }
});

test("group-backed memberships refresh before the discount is returned", async () => {
  const deps = dependencies({
    getMembership: (() => {
      let count = 0;
      return async () => count++ === 0
        ? { ...activeMembership, source: "square_group_sync", plan: null }
        : activeMembership;
    })(),
  });
  assert.equal((await resolveKioskMemberDiscount(reference, deps, now)).discountPercent, 10);
  assert.equal(deps.calls.sync, 1);
});

test("public QR lookup returns only discount eligibility and percentage", async t => {
  const app = express();
  app.use(express.json());
  registerKioskMemberDiscountRoute(app, {
    resolve: code => resolveKioskMemberDiscount(code, dependencies(), now),
    rateLimited: () => false,
    warn: () => assert.fail("unexpected resolver failure"),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/orders/kiosk-member-discount`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ reference }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.deepEqual(body, { eligible: true, discountPercent: 10 });
  assert(!JSON.stringify(body).includes("Private Member"));
  assert(!JSON.stringify(body).includes("member@example.test"));
  assert(!JSON.stringify(body).includes("SQ_CUSTOMER_42"));
});
