import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { encrypt, decrypt } from "../encryption";
import { createWalletUpdateService, walletContentHash } from "./update-service";
import type * as Store from "./update-store";
import type { CustomerWalletPass } from "@workspace/db";
import type { CustomerPassDetails, PassSigner } from "./pass-core";

function fixture() {
  let details: CustomerPassDetails = { customerName: "Fixture Customer", membershipType: "VIP" };
  let due = true, sent = 0, removed = 0, failNotify = false, invalid = false;
  const pass: CustomerWalletPass = {
    serial: "a".repeat(64), customerId: 1, referenceEncrypted: encrypt("fixture-reference"),
    tokenEncrypted: encrypt("fixture-token"), contentHash: walletContentHash(details), revision: 10,
    notifiedRevision: 10, nextCheckAt: new Date(), leaseUntil: null, failures: 0,
  };
  const repository: typeof Store = {
    ensureUpdatePass: async () => ({ ...pass }), getUpdatePass: async () => ({ ...pass }),
    passAuthorized: () => true, registerUpdateDevice: async () => true,
    unregisterUpdateDevice: async () => {}, listUpdatedPasses: async () => null,
    commitPassContent: async (_old, hash) => {
      if (pass.contentHash !== hash) { pass.contentHash = hash; pass.revision++; }
      return { ...pass };
    },
    claimUpdateWork: async () => {
      if (!due) return [];
      due = false; return [{ ...pass }];
    },
    passDevices: async () => [{ deviceHash: "fixture-device", pushTokenEncrypted: encrypt("a".repeat(64)) }],
    renewUpdateLease: async () => {},
    removeInvalidDevice: async () => { removed++; },
    finishUpdateWork: async (_serial, revision, failures) => {
      pass.failures = failures;
      if (!failures) pass.notifiedRevision = revision;
    },
    queueWalletMembershipRefresh: async () => {},
  };
  const service = createWalletUpdateService(express(), {
    repository, enabled: () => true, url: () => "https://wallet.example.test/api/wallet",
    signer: () => ({} as PassSigner), images: async () => ({}), details: async () => details,
    notify: async () => {
      sent++;
      if (failNotify) throw new Error("fixture APNs outage");
      return invalid ? "invalid" : "sent";
    },
  });
  return { pass, service, get sent() { return sent; }, get removed() { return removed; },
    change(value: string, loyaltyPoints?: number) {
      details = { ...details, membershipType: value, ...(loyaltyPoints !== undefined ? { loyaltyPoints } : {}) };
      due = true;
    },
    retry() { due = true; failNotify = false; }, fail() { failNotify = true; },
    invalidate() { invalid = true; } };
}
test("Wallet worker updates membership and loyalty points without changing customer QR or token", async () => {
  const f = fixture();
  await f.service.reconcile();
  assert.equal(f.sent, 0, "Unchanged passes do not create push traffic");
  f.change("Pink");
  await f.service.reconcile();
  assert.equal(f.sent, 1);
  assert.equal(f.pass.revision, 11);
  assert.equal(f.pass.notifiedRevision, 11);
  assert.equal(decrypt(f.pass.referenceEncrypted), "fixture-reference");
  assert.equal(decrypt(f.pass.tokenEncrypted), "fixture-token");
  f.change("Pink", 275);
  await f.service.reconcile();
  assert.equal(f.sent, 2);
  assert.equal(f.pass.revision, 12);
});
test("Wallet push outage retains pending revision for durable retry; invalid devices are removed", async () => {
  const f = fixture();
  f.change("No active membership"); f.fail();
  await f.service.reconcile();
  assert.equal(f.pass.failures, 1);
  assert.equal(f.pass.notifiedRevision, 10);
  assert.equal(f.pass.revision, 11);
  f.retry();
  await f.service.reconcile();
  assert.equal(f.sent, 2);
  assert.equal(f.pass.notifiedRevision, 11);
  assert.equal(f.pass.failures, 0);
  f.change("Platinum"); f.invalidate();
  await f.service.reconcile();
  assert.equal(f.removed, 1);
});
