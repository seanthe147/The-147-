import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { Server } from "node:http";
import { registerWalletUpdateProtocol } from "./update-protocol";
import { PASS_TYPE_IDENTIFIER } from "./pass-core";
import { resolvePassDetails } from "./pass-details";

test("Wallet protocol scopes registration, download and removal to each pass capability", async () => {
  const app = express();
  app.use(express.json());
  const serial = "a".repeat(64), other = "b".repeat(64), device = "d".repeat(32);
  const passes = new Map([[serial, { serial, token: "fixture-one" }], [other, { serial: other, token: "fixture-two" }]]);
  const registered = new Map<string, Set<string>>();
  let downloads = 0, failures = 0;
  registerWalletUpdateProtocol(app, {
    get: async id => passes.get(id),
    authorized: (pass, header) => !!pass && header === `ApplePass ${pass.token}`,
    register: async (pass, id) => {
      const set = registered.get(id) ?? new Set();
      const created = !set.has(pass.serial);
      set.add(pass.serial); registered.set(id, set);
      return created;
    },
    unregister: async (id, dev) => { registered.get(dev)?.delete(id); },
    list: async (id, since) => {
      const serialNumbers = [...(registered.get(id) ?? [])];
      return !serialNumbers.length || since === 9 ? null : { serialNumbers, lastUpdated: "9" };
    },
    download: async () => { downloads++; return Buffer.from("signed-pass-fixture"); },
    failed: () => { failures++; },
  });
  const server: Server = await new Promise(resolve => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/wallet/v1`;
  const registration = `${base}/devices/${device}/registrations/${PASS_TYPE_IDENTIFIER}/${serial}`;
  const request = (url: string, method: string, authorization?: string, body?: unknown) =>
    fetch(url, { method, headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  try {
    const body = { pushToken: "c".repeat(64) };
    for (const auth of [undefined, "Bearer customer-session", "ApplePass fixture-two"]) {
      assert.equal((await request(registration, "POST", auth, body)).status, 401);
    }
    assert.equal(registered.size, 0);
    assert.equal((await request(registration, "POST", "ApplePass fixture-one", body)).status, 201);
    assert.equal((await request(registration, "POST", "ApplePass fixture-one", body)).status, 200);
    assert.equal((await request(registration, "POST", "ApplePass fixture-one", { pushToken: "bad" })).status, 400);
    const listURL = `${base}/devices/${device}/registrations/${PASS_TYPE_IDENTIFIER}`;
    const list = await fetch(listURL);
    assert.match(list.headers.get("cache-control")!, /no-store/);
    assert.deepEqual(await list.json(), { serialNumbers: [serial], lastUpdated: "9" });
    assert.equal((await fetch(listURL + "?passesUpdatedSince=9")).status, 204);
    assert.equal((await fetch(listURL + "?passesUpdatedSince=-1")).status, 400);
    assert.equal((await fetch(listURL.replace(device, "e".repeat(32)))).status, 204);
    const downloadURL = `${base}/passes/${PASS_TYPE_IDENTIFIER}/${serial}`;
    assert.equal((await fetch(downloadURL)).status, 401);
    assert.equal((await request(downloadURL, "GET", "ApplePass fixture-two")).status, 401);
    const download = await request(downloadURL, "GET", "ApplePass fixture-one");
    assert.equal(download.status, 200);
    assert.match(download.headers.get("content-type")!, /application\/vnd.apple.pkpass/);
    assert.equal(await download.text(), "signed-pass-fixture");
    assert.equal(downloads, 1);
    assert.equal((await request(registration, "DELETE", "ApplePass fixture-two")).status, 401);
    assert.equal((await request(registration, "DELETE", "ApplePass fixture-one")).status, 200);
    assert.equal((await request(registration, "DELETE", "ApplePass fixture-one")).status, 200);
    assert.equal((await fetch(listURL)).status, 204);
    assert.equal((await request(base + "/log", "POST", undefined, { logs: ["private device diagnostic"] })).status, 200);
    assert.equal(failures, 0);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("pass labels follow effective membership, not scheduled upgrades or stale groups", () => {
  const now = new Date("2026-11-24T12:00:00Z");
  const customer = { name: "Fixture Customer", email: "fixture@example.test", emailVerified: true, expiresAt: null };
  const reference = "fixture-customer-reference";
  const remote = { id: "SQUAREFIXTURE", reference_id: reference, email_address: customer.email, group_ids: ["vip"] };
  const invitations = [{ name: "VIP", tier: "vip", squareCustomerGroupId: "vip" }];
  const subscription = { status: "active", currentPeriodEnd: "2027-01-01",
    plan: { name: "Pink", tier: "pink", active: true } };
  const details = (sub: typeof subscription | null) => resolvePassDetails(customer, reference, [remote], sub, invitations, now);
  assert.equal(details(subscription).membershipType, "Pink");
  assert.equal(details({ ...subscription, plan: { name: "Platinum", tier: "black", active: true } }).membershipType, "Platinum");
  assert.equal(details({ ...subscription, status: "pending_upgrade" }).membershipType, "VIP");
  for (const status of ["paused", "frozen", "held", "cancelled", "payment_failed", "expired"]) {
    assert.equal(details({ ...subscription, status }).membershipType, "No active membership");
  }
  assert.equal(details({ ...subscription, currentPeriodEnd: "2026-11-24" }).membershipType, "No active membership");
  assert.equal(details(null).membershipType, "VIP");
  assert.equal(resolvePassDetails(customer, reference, [{ ...remote, group_ids: [] }],
    { ...subscription, plan: { name: "VIP", tier: "vip", active: true } }, invitations, now).membershipType,
    "No active membership", "A stale local VIP record cannot restore a removed Square invitation");
  assert.equal(resolvePassDetails(customer, reference, [{ ...remote, group_ids: [] }], null, invitations, now).membershipType, "No active membership");
  assert.equal(resolvePassDetails(customer, reference, [{ ...remote, email_address: "someone-else@example.test" }],
    subscription, invitations, now).voided, true);
  assert.equal(resolvePassDetails(customer, reference, [remote, remote], subscription, invitations, now).voided, true);
  assert.deepEqual(resolvePassDetails(undefined, reference, [], null, [], now),
    { customerName: "Customer", membershipType: "Account unavailable", voided: true });
});
