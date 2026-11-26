import test from "node:test";
import assert from "node:assert/strict";
import { db, pool, customerWalletDevices, customerWalletPasses } from "@workspace/db";
import { eq } from "drizzle-orm";
import { decrypt } from "../encryption";
import * as store from "./update-store";

test("PostgreSQL preserves Wallet identity, authorization, registration ownership and durable revisions", async () => {
  try {
    const simultaneous = await Promise.all(Array.from({ length: 8 }, () =>
      store.ensureUpdatePass(1, "fixture-reference-customer-one")));
    assert.equal(new Set(simultaneous.map(pass => pass.serial)).size, 1);
    assert.equal(new Set(simultaneous.map(pass => decrypt(pass.tokenEncrypted))).size, 1);
    const first = simultaneous[0];
    const token = decrypt(first.tokenEncrypted);
    assert.ok(first.tokenEncrypted.startsWith("enc:"));
    assert.ok(first.referenceEncrypted.startsWith("enc:"));
    assert.equal(store.passAuthorized(first, `ApplePass ${token}`), true);
    assert.equal(store.passAuthorized(first, `Bearer ${token}`), false);
    assert.equal(store.passAuthorized(first, "ApplePass wrong"), false);
    assert.equal(store.passAuthorized(undefined, `ApplePass ${token}`), false);
    const second = await store.ensureUpdatePass(2, "fixture-reference-customer-two");
    assert.equal(store.passAuthorized(second, `ApplePass ${token}`), false);
    await assert.rejects(store.ensureUpdatePass(1, "changed-reference-must-not-replace"));
    const device = "fixture-device-library-identifier-one";
    const anotherDevice = "fixture-device-library-identifier-two";
    assert.equal(await store.registerUpdateDevice(first, device, "a".repeat(64)), true);
    assert.equal(await store.registerUpdateDevice(first, device, "a".repeat(64)), false);
    assert.equal(await store.registerUpdateDevice(second, device, "b".repeat(64)), true);
    await store.registerUpdateDevice(second, anotherDevice, "c".repeat(64));
    const before = await store.listUpdatedPasses(device);
    assert.equal(before?.serialNumbers.length, 2);
    assert.equal(await store.listUpdatedPasses("unknown-device"), null);
    assert.equal(await store.listUpdatedPasses(device, Number(before!.lastUpdated)), null);
    const updated = await store.commitPassContent(first, "membership-content-one");
    assert.ok(updated.revision > Number(before!.lastUpdated));
    const stale = await store.commitPassContent(first, "stale-content-must-not-overwrite");
    assert.equal(stale.contentHash, "membership-content-one");
    const latest = await store.listUpdatedPasses(device, Number(before!.lastUpdated));
    assert.deepEqual(latest?.serialNumbers, [first.serial]);
    const [claimOne, claimTwo] = await Promise.all([store.claimUpdateWork(), store.claimUpdateWork()]);
    assert.equal(new Set([...claimOne, ...claimTwo].map(pass => pass.serial)).size, 2, "Workers lease different passes");
    assert.equal((await store.claimUpdateWork()).length, 0);
    await store.finishUpdateWork(first.serial, updated.revision, 1);
    const pending = await store.getUpdatePass(first.serial);
    assert.equal(pending?.notifiedRevision, 0, "A failed push must remain pending");
    assert.equal(pending?.failures, 1);
    assert.ok(pending!.nextCheckAt > new Date());
    await store.queueWalletMembershipRefresh(1);
    assert.equal((await store.claimUpdateWork())[0].serial, first.serial);
    await store.finishUpdateWork(first.serial, updated.revision, 0);
    assert.equal((await store.getUpdatePass(first.serial))?.notifiedRevision, updated.revision);
    // Removing one pass must not remove another pass on the same device.
    await store.unregisterUpdateDevice(first.serial, device);
    assert.deepEqual((await store.listUpdatedPasses(device))?.serialNumbers, [second.serial]);
    const oldDestination = (await store.passDevices(second.serial))[0];
    await store.registerUpdateDevice(second, device, "d".repeat(64));
    await store.removeInvalidDevice(oldDestination.deviceHash, oldDestination.pushTokenEncrypted);
    assert.equal((await store.passDevices(second.serial)).length, 2, "Stale APNs errors cannot delete a refreshed device");
    await store.unregisterUpdateDevice(second.serial, device);
    await store.unregisterUpdateDevice(second.serial, anotherDevice);
    assert.equal((await db.select().from(customerWalletDevices)).length, 0);
    await pool.query("DELETE FROM customers WHERE id=1");
    const retained = (await db.select().from(customerWalletPasses).where(eq(customerWalletPasses.serial, first.serial)))[0];
    assert.equal(retained.customerId, null, "An existing pass can still be voided after account deletion");
    assert.equal(store.passAuthorized(retained, `ApplePass ${token}`), true);
  } finally { await pool.end(); }
});
