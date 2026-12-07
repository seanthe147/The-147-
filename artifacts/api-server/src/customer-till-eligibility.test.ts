import test from "node:test";
import assert from "node:assert/strict";
import {
  decideCustomerTillEligibility, verifyCustomerTillEntitlements, type TillMembershipProof,
} from "./customer-till-eligibility.ts";

const noAccess = {
  emailVerified: true,
  activeMembership: false,
  squareMemberGroup: false,
  enrolledInActiveLoyaltyProgram: false,
  lookupFailed: false,
};

test("active memberships, mapped Square member groups, and enrolled Rewards accounts qualify", () => {
  assert.equal(decideCustomerTillEligibility({ ...noAccess, activeMembership: true }), "eligible");
  assert.equal(decideCustomerTillEligibility({ ...noAccess, squareMemberGroup: true }), "eligible");
  assert.equal(decideCustomerTillEligibility({
    ...noAccess, enrolledInActiveLoyaltyProgram: true,
  }), "eligible");
});

test("verified accounts without membership or active Rewards enrollment do not qualify", () => {
  assert.equal(decideCustomerTillEligibility(noAccess), "denied");
});

test("unverified accounts never qualify, even when another entitlement is present", () => {
  assert.equal(decideCustomerTillEligibility({
    ...noAccess, emailVerified: false, activeMembership: true,
  }), "verification_required");
  assert.equal(decideCustomerTillEligibility({
    ...noAccess, emailVerified: false, enrolledInActiveLoyaltyProgram: true,
  }), "verification_required");
});

test("uncertain membership or Rewards lookups fail closed as unavailable, not eligible", () => {
  assert.equal(decideCustomerTillEligibility({ ...noAccess, lookupFailed: true }), "unavailable");
  assert.equal(decideCustomerTillEligibility({
    ...noAccess, enrolledInActiveLoyaltyProgram: true, lookupFailed: true,
  }), "eligible");
});

const now = new Date("2026-12-02T15:00:00Z");
const activeSub: TillMembershipProof = {
  source: "app", status: "active", cancelledAt: null,
  currentPeriodEnd: "2026-12-31", plan: { active: true },
};

function serviceFixture(subscription: TillMembershipProof | null) {
  let loyaltyCalls = 0;
  const deps = {
    emailVerified: true, now,
    getSubscription: async () => subscription,
    checkSquareGroup: async () => false,
    checkLoyalty: async () => { loyaltyCalls++; return false; },
  };
  return { deps, get loyaltyCalls() { return loyaltyCalls; } };
}

test("access service denies removed group members despite an active cached group-sync row", async () => {
  const f = serviceFixture({ ...activeSub, source: "square_group_sync", currentPeriodEnd: null });
  const result = await verifyCustomerTillEntitlements(f.deps);
  assert.equal(result.activeMembership, false);
  assert.equal(result.squareGroupMember, false);
  assert.equal(f.loyaltyCalls, 1, "cached group proof must not suppress the independent Rewards check");
  assert.equal(result.eligibility, "denied");
});

test("access service rejects expired, cancelled and invalid local memberships without Rewards", async () => {
  for (const changes of [
    { currentPeriodEnd: "2026-12-01" },
    { currentPeriodEnd: "2026-12-02T14:59:59Z" },
    { currentPeriodEnd: "not-a-date" },
    { currentPeriodEnd: "2026-02-30" },
    { cancelledAt: new Date("2026-12-01T10:00:00Z") },
    { status: "cancelled" },
    { plan: { active: false } },
    { plan: null },
  ]) {
    const f = serviceFixture({ ...activeSub, ...changes });
    const result = await verifyCustomerTillEntitlements(f.deps);
    assert.equal(result.activeMembership, false, JSON.stringify(changes));
    assert.equal(result.eligibility, "denied");
    assert.equal(f.loyaltyCalls, 1);
  }
});

test("access service retains independent membership, group or Rewards entitlements", async () => {
  const member = serviceFixture(activeSub);
  assert.equal((await verifyCustomerTillEntitlements(member.deps)).eligibility, "eligible");
  assert.equal(member.loyaltyCalls, 0);
  for (const sub of [
    { ...activeSub, source: "square_group_sync" },
    { ...activeSub, cancelledAt: now },
    { ...activeSub, currentPeriodEnd: "2020-01-01" },
  ]) {
    const loyalty = serviceFixture(sub);
    loyalty.deps.checkLoyalty = async () => true;
    assert.equal((await verifyCustomerTillEntitlements(loyalty.deps)).eligibility, "eligible");
    const group = serviceFixture(sub);
    group.deps.checkSquareGroup = async () => true;
    assert.equal((await verifyCustomerTillEntitlements(group.deps)).eligibility, "eligible");
    assert.equal(group.loyaltyCalls, 0);
  }
});

test("access service cannot use a cached group row to bypass an unavailable current group check", async () => {
  const f = serviceFixture({ ...activeSub, source: "square_group_sync" });
  f.deps.checkSquareGroup = async () => { throw new Error("Square unavailable"); };
  assert.equal((await verifyCustomerTillEntitlements(f.deps)).eligibility, "unavailable");
  f.deps.checkLoyalty = async () => true;
  assert.equal((await verifyCustomerTillEntitlements(f.deps)).eligibility, "eligible");
});

test("date-only membership periods include the full venue business date", async () => {
  const f = serviceFixture({ ...activeSub, currentPeriodEnd: "2026-12-02" });
  assert.equal((await verifyCustomerTillEntitlements(f.deps)).eligibility, "eligible");
  f.deps.now = new Date("2026-12-03T00:00:00Z");
  assert.equal((await verifyCustomerTillEntitlements(f.deps)).eligibility, "denied");
});
