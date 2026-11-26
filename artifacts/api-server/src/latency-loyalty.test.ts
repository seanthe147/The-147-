import assert from "node:assert/strict";
import test from "node:test";
import { readLoyalty } from "./loyalty-read";

function fixture() {
  const customer = { id: 10, phone: "07700000000", email: "fixture@example.test", squareLoyaltyAccountId: "stub" as string | null };
  const settings = new Map<string, string>();
  const calls: string[] = [];
  let nowBalance = 123;
  const deps = {
    getSetting: async (key: string) => settings.get(key) ?? null,
    setSetting: async (key: string, value: string) => { settings.set(key, value); },
    setSquareLoyaltyAccountId: async (_id: number, id: string | null) => { calls.push("link"); customer.squareLoyaltyAccountId = id; },
    getLoyaltyAccount: async (id: string) => { calls.push("balance"); return { id, balance: nowBalance, lifetime_points: id === "stub" ? 1 : 1000 }; },
    searchSquareCustomerByEmail: async (_email: string) => { calls.push("email"); return { id: "sqCustomer" }; },
    searchLoyaltyAccountByCustomerId: async (_id: string) => { calls.push("emailAccount"); return { id: "main", balance: nowBalance, lifetime_points: 1000 }; },
    searchLoyaltyAccount: async (_phone: string) => { calls.push("phone"); return { id: "stub", balance: 1, lifetime_points: 1 }; },
    searchLoyaltyEvents: async (_id: string, _limit: number) => { calls.push("events"); return []; },
    searchIssuedRewards: async (_id: string) => { calls.push("rewards"); return []; },
  };
  return { customer, settings, calls, deps, changeBalance: (value: number) => { nowBalance = value; } };
}

test("highest lifetime account is retained; warm reads make only three concurrent Square calls", async () => {
  const f = fixture();
  const [a, b] = await Promise.all([readLoyalty({ ...f.customer }, f.deps), readLoyalty({ ...f.customer }, f.deps)]);
  assert.equal(a.account.id, "main");
  assert.equal(b.account.id, "main");
  assert.equal(f.calls.filter(c => c === "email").length, 1);
  assert.equal(f.calls.filter(c => c === "phone").length, 1);
  assert.equal(f.customer.squareLoyaltyAccountId, "main");
  f.calls.length = 0;
  f.changeBalance(456);
  // All three must start before any is allowed to finish.
  const started: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const start = async (name: string) => {
    started.push(name);
    if (started.length === 3) release();
    await gate;
  };
  const result = await readLoyalty(f.customer, {
    ...f.deps,
    getLoyaltyAccount: async id => { await start("balance"); return f.deps.getLoyaltyAccount(id); },
    searchLoyaltyEvents: async (id, limit) => { await start("events"); return f.deps.searchLoyaltyEvents(id, limit); },
    searchIssuedRewards: async id => { await start("rewards"); return f.deps.searchIssuedRewards(id); },
  });
  assert.equal(result.account.balance, 456);
  assert.deepEqual(f.calls.sort(), ["balance", "events", "rewards"]);
});

test("identity changes, expiry and forced reconciliation repeat duplicate-account checks", async () => {
  const f = fixture();
  await readLoyalty(f.customer, f.deps);
  for (const change of [
    () => { f.customer.email = "changed@example.test"; },
    () => { f.customer.phone = "07700000001"; },
    () => {
      const marker = JSON.parse(f.settings.get("loyalty.reconciled.10")!);
      marker.at -= 11 * 60_000;
      f.settings.set("loyalty.reconciled.10", JSON.stringify(marker));
    },
  ]) {
    f.calls.length = 0;
    change();
    await readLoyalty(f.customer, f.deps);
    assert.ok(f.calls.includes("email"));
  }
  f.calls.length = 0;
  await readLoyalty(f.customer, f.deps, true);
  assert.ok(f.calls.includes("email"));
});

test("upstream errors retain mappings and do not validate incomplete reconciliation", async () => {
  const f = fixture();
  const failing = async (): Promise<any> => { throw new Error("Square unavailable"); };
  await assert.rejects(readLoyalty(f.customer, {
    ...f.deps, getLoyaltyAccount: failing,
  }), /unavailable/);
  assert.equal(f.customer.squareLoyaltyAccountId, "stub");
  assert.equal(f.settings.size, 0);
  await readLoyalty(f.customer, { ...f.deps, searchSquareCustomerByEmail: failing });
  assert.equal(f.settings.size, 0);
  assert.equal(f.customer.squareLoyaltyAccountId, "stub");
  // Coalesced failed work was cleared; next request can heal the link.
  assert.equal((await readLoyalty(f.customer, f.deps)).account.id, "main");
});

test("definitively missing account reconciles immediately and confirmed absence clears mapping", async () => {
  const f = fixture();
  await readLoyalty(f.customer, f.deps);
  const missing = async () => null;
  const result = await readLoyalty(f.customer, {
    ...f.deps, getLoyaltyAccount: missing, searchSquareCustomerByEmail: missing, searchLoyaltyAccount: missing,
  });
  assert.equal(result.account, null);
  assert.equal(f.customer.squareLoyaltyAccountId, null);
});

test("malformed freshness marker and initial unlinked customer reconcile safely", async () => {
  const f = fixture();
  f.customer.squareLoyaltyAccountId = null;
  f.settings.set("loyalty.reconciled.10", "malformed");
  const result = await readLoyalty(f.customer, f.deps);
  assert.equal(result.account.id, "main");
  assert.equal(f.customer.squareLoyaltyAccountId, "main");
});

test("a Square 404 invalidates a fresh account mapping and searches for its replacement", async () => {
  const f = fixture();
  await readLoyalty(f.customer, f.deps);
  f.calls.length = 0;
  const result = await readLoyalty(f.customer, {
    ...f.deps,
    getLoyaltyAccount: async () => { throw Object.assign(new Error("deleted"), { statusCode: 404 }); },
    searchLoyaltyAccountByCustomerId: async () => ({ id: "replacement", lifetime_points: 2000 }),
  });
  assert.equal(result.account.id, "replacement");
  assert.equal(f.customer.squareLoyaltyAccountId, "replacement");
  assert.ok(f.calls.includes("email"));
});
