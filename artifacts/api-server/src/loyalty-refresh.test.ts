import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { customers } from "@workspace/db/schema";
import { db, storage } from "./storage";
import { loyaltySnapshot, primaryLoyaltyAccount } from "./loyalty-refresh";

test("loyalty mapping freshness persists, coalesces, expires and changes with identity; balances remain live", async () => {
  if (process.env.MEMBERSHIP_BILLING_ISOLATED_TEST !== "yes") throw new Error("Use isolated test runner");
  const original = globalThis.fetch;
  const customer = await storage.createCustomer("loyalty-refresh@example.invalid", "Fixture", "07700900123", "!locked");
  let lookups = 0, active = 0, peak = 0, fail = false, balance = 10;
  globalThis.fetch = async input => {
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 10)); active--;
    if (fail) throw new Error("provider offline");
    const url = String(input);
    if (url.includes("/accounts/main")) return Response.json({loyalty_account:{id:"main",balance,lifetime_points:100}});
    if (url.includes("/events/search")) return Response.json({events:[]});
    if (url.includes("/rewards/search")) return Response.json({rewards:[]});
    throw new Error("Unexpected provider request");
  };
  const reconcile = async () => {
    lookups++;
    if (fail) throw new Error("provider offline");
    const account = primaryLoyaltyAccount([{id:"stub",lifetime_points:2},{id:"main",lifetime_points:100,balance}]);
    await storage.setSquareLoyaltyAccountId(customer.id, account.id);
    return {account,reliable:true};
  };
  try {
    const initial = await Promise.all(Array.from({length:8}, () => loyaltySnapshot(customer,reconcile)));
    assert.equal(lookups,1); assert.equal(initial[0].account.id,"main");
    let fresh = (await storage.getCustomerById(customer.id))!;
    assert.ok(fresh.loyaltyReconciledAt);
    balance = 25; peak = 0;
    assert.equal((await loyaltySnapshot(fresh,reconcile)).account.balance,25);
    assert.equal(lookups,1); assert.equal(peak,3);
    fail = true;
    await assert.rejects(loyaltySnapshot(fresh,reconcile), /offline/);
    assert.equal((await storage.getCustomerById(customer.id))!.squareLoyaltyAccountId,"main");
    fail = false;
    const oldFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes("/accounts/main")) throw new Error("direct lookup failed");
      return oldFetch(input, init);
    };
    const recovered = await loyaltySnapshot(fresh, async () => ({
      account: primaryLoyaltyAccount([null, {id:"main",balance:25,lifetime_points:100}]),
      reliable: false,
    }));
    assert.equal(recovered.account.id,"main");
    assert.equal((await storage.getCustomerById(customer.id))!.squareLoyaltyAccountId,"main");
    globalThis.fetch = oldFetch;
    lookups = 1;
    await storage.updateCustomer(customer.id,{phone:"07700900999"});
    fresh=(await storage.getCustomerById(customer.id))!;
    await loyaltySnapshot(fresh,reconcile);
    assert.equal(lookups,2);
    await db.update(customers).set({loyaltyReconciledAt:new Date(Date.now()-16*60_000)}).where(eq(customers.id,customer.id));
    fresh=(await storage.getCustomerById(customer.id))!;
    await loyaltySnapshot(fresh,reconcile);
    assert.equal(lookups,3);
  } finally { globalThis.fetch=original;await db.delete(customers).where(eq(customers.id,customer.id)); }
});
