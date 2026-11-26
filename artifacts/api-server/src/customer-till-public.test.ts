import test from "node:test";
import assert from "node:assert/strict";
import { publicCustomerTillCode, type PublicTillDependencies, type TillOperation } from "./customer-till-public";
import type { SquareTillCustomer } from "./customer-till-code-core";

const customer = { id: 42, name: "Example Customer", email: "verified@example.test", emailVerified: true, squareCustomerId: null };
function fixture(existing = false) {
  let op: TillOperation | null = null;
  let remote: SquareTillCustomer | undefined = existing ? { id: "SQUARECUSTOMER42", email_address: customer.email, version: 1 } : undefined;
  let creates = 0, writes = 0, binds = 0;
  const deps: PublicTillDependencies = {
    emailHash: e => `fixture-hash-${e}`,
    load: async () => op && { ...op },
    reserve: async candidate => ({ ...(op ??= { ...candidate }) }),
    claim: async (_id, phase) => {
      if (op?.phase !== "reserved") return false;
      op.phase = phase; return true;
    },
    bind: async (_c, intent, id, persist) => {
      if (persist) { binds++; op!.squareCustomerId = id; }
      assert.equal(intent.customerId, customer.id);
    },
    findCustomers: async () => remote ? [{ ...remote }] : [],
    getCustomer: async () => { if (!remote) throw new Error("offline"); return { ...remote }; },
    searchReference: async reference => remote?.reference_id === reference ? [{ ...remote }] : [],
    create: async (_name, email, reference, key) => {
      creates++; assert.equal(key, op?.idempotencyKey);
      assert.equal(op?.phase, "create_sent");
      remote = { id: "SQUARECUSTOMER42", email_address: email, reference_id: reference, version: 1 };
      return { ...remote };
    },
    setReference: async (_id, reference, version) => {
      writes++; assert.equal(op?.phase, "reference_sent");
      assert.equal(version, remote?.version);
      remote = { ...remote!, reference_id: reference, version: version + 1 };
    },
  };
  return { deps, get op() { return op; }, get remote() { return remote; }, set remote(v) { remote = v; },
    get creates() { return creates; }, get writes() { return writes; }, get binds() { return binds; } };
}

test("verified non-members are eligible; reads never reserve, link or create", async () => {
  const f = fixture();
  assert.deepEqual(await publicCustomerTillCode(customer, false, f.deps), { eligible: true, reference: null });
  assert.equal(f.op, null); assert.equal(f.creates + f.writes + f.binds, 0);
  assert.deepEqual(await publicCustomerTillCode({ ...customer, emailVerified: false }, false, f.deps),
    { eligible: false, reference: null, verificationRequired: true });
  await assert.rejects(publicCustomerTillCode({ ...customer, emailVerified: false }, true, f.deps), /Verify your email/);
});
test("simultaneous first setup creates once with a durable key/reference; retries and devices reuse it", async () => {
  const f = fixture();
  const results = await Promise.allSettled(Array.from({ length: 12 }, () => publicCustomerTillCode(customer, true, f.deps)));
  assert.equal(f.creates, 1); assert.equal(f.writes, 0);
  const ready = await publicCustomerTillCode(customer, true, f.deps);
  assert.equal(ready.reference, f.op?.reference);
  for (const result of results) if (result.status === "fulfilled") assert.equal(result.value.reference, ready.reference);
  assert.equal((await publicCustomerTillCode(customer, false, f.deps)).reference, ready.reference);
});
test("one exact verified match is linked without creation; compatible references are retained", async () => {
  const f = fixture(true);
  f.remote = { ...f.remote!, reference_id: "existing-saved-pass-reference" };
  assert.equal((await publicCustomerTillCode(customer, true, f.deps)).reference, "existing-saved-pass-reference");
  assert.equal(f.creates + f.writes, 0);
});
test("duplicate email, mismatching email, merges and incompatible references fail closed", async () => {
  const f = fixture(true);
  f.deps.findCustomers = async () => [f.remote!, { ...f.remote!, id: "ANOTHERCUSTOMER42" }];
  await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /More than one/);
  f.deps.findCustomers = async () => [f.remote!];
  f.remote = { ...f.remote!, email_address: "someone-else@example.test" };
  await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /staff review/);
  f.remote = { ...f.remote!, email_address: customer.email, reference_id: "external reference!" };
  await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /staff review/);
  f.remote = { ...f.remote!, reference_id: undefined, id: "SURVIVINGCUSTOMER42" };
  await assert.rejects(publicCustomerTillCode({ ...customer, squareCustomerId: "OLDMERGEDCUSTOMER42" }, true, f.deps), /staff review/);
  assert.equal(f.creates + f.writes, 0);
});
test("lost creation response is recovered read-only and never replayed even if not committed", async () => {
  for (const committed of [true, false]) {
    const f = fixture();
    const create = f.deps.create;
    let attempts = 0;
    f.deps.create = async (...args) => { attempts++; if (committed) await create(...args); throw new Error("timeout"); };
    if (committed) assert.ok((await publicCustomerTillCode(customer, true, f.deps)).reference);
    else await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /not confirmed/);
    if (committed) await publicCustomerTillCode(customer, true, f.deps);
    else await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /not confirmed/);
    assert.equal(attempts, 1);
  }
});
test("read-only status checks never claim or create a reserved operation", async () => {
  const f = fixture();
  const reserved = {
    customerId: customer.id,
    reference: "reserved-reference",
    squareCustomerId: null,
    emailHash: f.deps.emailHash(customer.email),
    idempotencyKey: "reserved-key",
    phase: "reserved",
  };
  f.deps.load = async () => ({ ...reserved });
  let claims = 0;
  f.deps.claim = async () => { claims++; return true; };
  assert.deepEqual(await publicCustomerTillCode(customer, false, f.deps), { eligible: true, reference: null });
  assert.equal(claims, 0);
  assert.equal(f.creates, 0);
  assert.equal(f.writes, 0);
});
test("read-only status checks recover a committed creation by its reservation without repeating it", async () => {
  const f = fixture();
  const op: TillOperation = {
    customerId: customer.id,
    reference: "reserved-reference",
    squareCustomerId: null,
    emailHash: f.deps.emailHash(customer.email),
    idempotencyKey: "reserved-key",
    phase: "create_sent",
  };
  f.deps.load = async () => ({ ...op });
  f.deps.findCustomers = async () => [];
  f.remote = {
    id: "SQUARECUSTOMER42",
    email_address: customer.email,
    reference_id: op.reference,
  };
  const result = await publicCustomerTillCode(customer, false, f.deps);
  assert.equal(result.reference, op.reference);
  assert.equal(f.creates, 0);
  assert.equal(f.writes, 0);
});
test("reference timeout retains intent and retries read-only; collisions and changed links never expose QR", async () => {
  const f = fixture(true);
  let attempts = 0;
  f.deps.setReference = async () => { attempts++; throw new Error("timeout"); };
  for (let i = 0; i < 2; i++) await assert.rejects(publicCustomerTillCode(customer, true, f.deps), /not confirmed/);
  assert.equal(attempts, 1);
  f.remote = { ...f.remote!, reference_id: f.op!.reference };
  assert.equal((await publicCustomerTillCode(customer, true, f.deps)).reference, f.op!.reference);
  f.remote = { ...f.remote!, reference_id: "unrelated-reference" };
  await assert.rejects(publicCustomerTillCode(customer, false, f.deps), /staff review/);
  const g = fixture(true);
  g.deps.searchReference = async () => [{ id: "OTHEROWNER12345" }];
  await assert.rejects(publicCustomerTillCode(customer, true, g.deps), /staff review/);
  assert.equal(g.writes, 0);
  const h = fixture(true);
  h.deps.bind = async () => { throw new Error("ownership conflict"); };
  await assert.rejects(publicCustomerTillCode(customer, true, h.deps), /ownership conflict/);
  assert.equal(h.writes, 0);
});
