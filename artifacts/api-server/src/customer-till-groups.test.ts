import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  groupCustomerTillCode, type GroupTillDependencies, type SquareTillCustomer, type TillReservation,
} from "./customer-till-code-core.ts";

const customer = { id: 42, email: "cohort@example.test", emailVerified: true, squareCustomerId: "SQUARECUSTOMER42" };

function fixture(group = "vip-group") {
  let remote: SquareTillCustomer = {
    id: customer.squareCustomerId, email_address: customer.email, version: 1, group_ids: [group],
  };
  let saved: TillReservation | null = null;
  let writes = 0, reservations = 0;
  const deps: GroupTillDependencies = {
    getCustomer: async () => ({ ...remote }),
    searchReference: async reference => remote.reference_id === reference ? [{ ...remote }] : [],
    setReference: async (_id, reference, version) => {
      if (version !== remote.version) throw new Error("version conflict");
      writes++;
      remote = { ...remote, reference_id: reference, version: version + 1 };
    },
    findCustomers: async () => [{ ...remote }],
    allowedGroups: async () => [
      { id: "vip-group", name: "VIP" },
      { id: "staff-group", name: "Staff" },
      { id: "platinum-group", name: "Platinum" },
      { id: "blue-group", name: "Blue" },
    ],
    getReservation: async () => saved,
    reserve: async record => {
      reservations++;
      if (!saved) saved = { ...record };
      return saved;
    },
  };
  return {
    deps,
    get remote() { return remote; }, set remote(value) { remote = value; },
    get saved() { return saved; }, set saved(value) { saved = value; },
    get writes() { return writes; }, get reservations() { return reservations; },
  };
}

test("any active mapped membership group gets setup access; GET never reserves or writes", async () => {
  for (const [group, name] of [["vip-group", "VIP"], ["staff-group", "Staff"], ["platinum-group", "Platinum"], ["blue-group", "Blue"]]) {
    const f = fixture(group);
    assert.deepEqual(await groupCustomerTillCode(customer, false, f.deps),
      { eligible: true, reference: null, membershipType: name });
    assert.equal(f.writes, 0);
    assert.equal(f.reservations, 0);
  }
});
test("public and unverified customers cannot provision codes", async () => {
  for (const f of [fixture("other-group"), fixture("public")]) {
    assert.equal((await groupCustomerTillCode(customer, false, f.deps)).eligible, false);
    await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /active mapped Square membership group/);
    assert.equal(f.writes + f.reservations, 0);
  }
  const f = fixture();
  const unverified = { ...customer, emailVerified: false };
  assert.equal((await groupCustomerTillCode(unverified, false, f.deps)).eligible, false);
  await assert.rejects(groupCustomerTillCode(unverified, true, f.deps), /verified/);
  assert.equal(f.writes + f.reservations, 0);
});
test("repeated and concurrent setup across instances keeps one durable code", async () => {
  const f = fixture();
  const results = await Promise.all(Array.from({ length: 8 }, () => groupCustomerTillCode(customer, true, f.deps)));
  assert.equal(new Set(results.map(result => result.reference)).size, 1);
  assert.equal(f.writes, 1);
  assert.equal(results[0].reference, f.saved?.reference);
  assert.match(results[0].reference!, /^147-[a-f0-9]{36}$/);
  assert.equal((await groupCustomerTillCode(customer, true, f.deps)).reference, f.saved?.reference);
  assert.equal((await groupCustomerTillCode(customer, false, f.deps)).reference, f.saved?.reference);
});
test("an unlinked app account may match one exact Square customer without creation", async () => {
  const f = fixture();
  assert.equal((await groupCustomerTillCode({ ...customer, squareCustomerId: null }, true, f.deps)).reference, f.saved?.reference);
  assert.equal(f.writes, 1);
  f.deps.findCustomers = async () => [];
  assert.equal((await groupCustomerTillCode({ ...customer, squareCustomerId: null }, false, f.deps)).eligible, false);
});
test("ambiguous email and mismatching linked identity never provision", async () => {
  const f = fixture();
  f.deps.findCustomers = async () => [f.remote, { ...f.remote, id: "OTHERPROFILE42" }];
  await assert.rejects(groupCustomerTillCode({ ...customer, squareCustomerId: null }, true, f.deps), /More than one/);
  f.remote = { ...f.remote, email_address: "different@example.test" };
  await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /staff review/);
  assert.equal(f.writes + f.reservations, 0);
});
test("merged profile uses current canonical ID only after exact email verification", async () => {
  const f = fixture();
  f.remote = { ...f.remote, id: "SURVIVINGPROFILE42" };
  await groupCustomerTillCode(customer, true, f.deps);
  assert.equal(f.saved?.squareCustomerId, "SURVIVINGPROFILE42");
});
test("suitable existing references are reused, not overwritten", async () => {
  const f = fixture();
  f.remote = { ...f.remote, reference_id: "existing-external-code" };
  const result = await groupCustomerTillCode(customer, true, f.deps);
  assert.equal(result.reference, "existing-external-code");
  assert.equal(f.saved?.reference, result.reference);
  assert.equal(f.writes, 0);
});
test("unsupported existing reference and reference collisions fail without overwriting", async () => {
  const f = fixture();
  f.remote = { ...f.remote, reference_id: "incompatible reference!" };
  await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /not been changed/);
  assert.equal(f.writes + f.reservations, 0);
  f.remote = { ...f.remote, reference_id: undefined };
  f.deps.searchReference = async () => [{ id: "ANOTHERPROFILE42" }];
  await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /already in use/);
  assert.equal(f.writes + f.reservations, 0);
});
test("customer and Square reservation conflicts cannot expose another account's QR", async () => {
  for (const changed of [{ customerId: 99 }, { squareCustomerId: "OTHERPROFILE42" }]) {
    const f = fixture();
    f.saved = { customerId: customer.id, squareCustomerId: customer.squareCustomerId, reference: "reserved-code-123", ...changed };
    await assert.rejects(groupCustomerTillCode(customer, false, f.deps), /another account/);
    assert.equal(f.writes, 0);
  }
});
test("committed timeout recovers by reading, uncommitted retry reuses the reservation", async () => {
  const f = fixture();
  const write = f.deps.setReference;
  f.deps.setReference = async (...args) => { await write(...args); throw new Error("timeout"); };
  assert.equal((await groupCustomerTillCode(customer, true, f.deps)).reference, f.saved?.reference);
  assert.equal(f.writes, 1);
  const g = fixture();
  const success = g.deps.setReference;
  g.deps.setReference = async () => { throw new Error("timeout"); };
  await assert.rejects(groupCustomerTillCode(customer, true, g.deps), /could not confirm/);
  const reserved = g.saved?.reference;
  g.deps.setReference = success;
  assert.equal((await groupCustomerTillCode(customer, true, g.deps)).reference, reserved);
});
test("missing version, provider outage and changed reference do not invent a code", async () => {
  const f = fixture();
  f.remote = { ...f.remote, version: undefined };
  await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /profile version/);
  assert.equal(f.writes, 0);
  f.deps.getCustomer = async () => { throw new Error("offline"); };
  await assert.rejects(groupCustomerTillCode(customer, false, f.deps), /offline/);
  const g = fixture();
  await groupCustomerTillCode(customer, true, g.deps);
  g.remote = { ...g.remote, reference_id: "different-reference" };
  await assert.rejects(groupCustomerTillCode(customer, false, g.deps), /not been changed/);
});
test("removal from Square group removes app and Wallet eligibility even with an existing QR", async () => {
  const f = fixture();
  await groupCustomerTillCode(customer, true, f.deps);
  f.remote = { ...f.remote, group_ids: [] };
  assert.deepEqual(await groupCustomerTillCode(customer, false, f.deps),
    { eligible: false, reference: null, membershipType: null });
  await assert.rejects(groupCustomerTillCode(customer, true, f.deps), /active mapped Square membership group/);
});
test("production wiring restricts QR to verified members or active Rewards customers", () => {
  const service = readFileSync("src/customer-till-access.ts", "utf8");
  assert.match(service, /getMembershipSubscriptionByCustomer/);
  assert.match(service, /readLoyalty/);
  assert.match(service, /program\?\.status === "ACTIVE"/);
  assert.match(service, /await verifyCustomerTillEntitlements\(/);
  assert.match(service, /\.filter\(plan => !!plan\.squareCustomerGroupId\)/);
  assert.doesNotMatch(service, /CUSTOMER_TILL_TEST_ACCOUNTS|parseTillTestAccounts/);
  assert.match(service, /pilot\?\.customerId === customer\.id/);
  assert.match(service, /\["all", "vip_staff", "pilot"\]\.includes\(mode\)/);
  assert.match(service, /mode === "off"/);
  assert.doesNotMatch(service, /addCustomerToGroup|removeCustomerFromGroup|staffRole|staffSession/);
  assert.match(readFileSync("src/wallet/customer-pass.ts", "utf8"), /customerTillAccess\(customer, false\)/);
  assert.match(readFileSync("src/customer-till-code.ts", "utf8"), /customerTillAccess\(customer, provision\)/);
});

test("enrollment, native/web signup, migration and saved cards share the identity reservation", () => {
  const routes = readFileSync("src/routes/routes.ts", "utf8");
  const billing = readFileSync("src/membership-billing.ts", "utf8");
  assert.doesNotMatch(routes + billing, /square\.createSquareCustomer\(/);
  assert.equal((routes.match(/await ensureSquareCustomerIdentity\(/g) ?? []).length, 5);
  assert.match(billing, /await ensureSquareCustomerIdentity\(customer\.id\)/);
  assert.match(readFileSync("src/customer-till-access.ts", "utf8"), /ensureSquareCustomerIdentity\(customer\.id, \{ reference, idempotencyKey \}\)/);
  const storage = readFileSync("src/storage.ts", "utf8");
  assert.match(storage, /await linkSquareCustomerIdentity\(id, squareCustomerId\)/);
  assert.match(storage, /await linkSquareCustomerIdentity\(customerId, card\.squareCustomerId\)/);
});
