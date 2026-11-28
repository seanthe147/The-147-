import { and, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db, customerWalletPasses as passes, customerWalletDevices as devices,
  customerWalletRegistrations as registrations, type CustomerWalletPass } from "@workspace/db";
import { encrypt, decrypt } from "../encryption";
import { logger } from "../lib/logger";
import { customerPassSerial, WalletPassError } from "./pass-core";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const revisionLock = sql`SELECT pg_advisory_xact_lock(147, 7721)`;

export function passAuthorized(pass: CustomerWalletPass | undefined, authorization: string | undefined): boolean {
  if (!pass || !authorization?.startsWith("ApplePass ") || authorization.length > 256) return false;
  const expected = createHash("sha256").update(decrypt(pass.tokenEncrypted)).digest();
  const received = createHash("sha256").update(authorization.slice(10)).digest();
  return timingSafeEqual(expected, received);
}

export async function ensureUpdatePass(customerId: number, reference: string) {
  const serial = customerPassSerial(reference);
  await db.insert(passes).values({ serial, customerId, referenceEncrypted: encrypt(reference),
    tokenEncrypted: encrypt(randomBytes(32).toString("base64url")) }).onConflictDoNothing();
  const pass = await getUpdatePass(serial);
  if (!pass || pass.customerId !== customerId || decrypt(pass.referenceEncrypted) !== reference) {
    throw new WalletPassError(409, "Your Wallet pass identity needs staff review.");
  }
  return pass;
}
export async function getUpdatePass(serial: string) {
  return (await db.select().from(passes).where(eq(passes.serial, serial)).limit(1))[0];
}
export async function registerUpdateDevice(pass: CustomerWalletPass, deviceId: string, pushToken: string) {
  const deviceHash = digest(deviceId);
  return db.transaction(async tx => {
    // Serialize updates/removal for the same device; never send network requests inside a lock.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${deviceHash}, 0))`);
    await tx.insert(devices).values({ deviceHash, pushTokenEncrypted: encrypt(pushToken) })
      .onConflictDoUpdate({ target: devices.deviceHash, set: { pushTokenEncrypted: encrypt(pushToken) } });
    const inserted = await tx.insert(registrations).values({ deviceHash, serial: pass.serial })
      .onConflictDoNothing().returning();
    return inserted.length > 0;
  });
}
export async function unregisterUpdateDevice(serial: string, deviceId: string) {
  const deviceHash = digest(deviceId);
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${deviceHash}, 0))`);
    await tx.delete(registrations).where(and(eq(registrations.serial, serial), eq(registrations.deviceHash, deviceHash)));
    const remaining = await tx.select({ serial: registrations.serial }).from(registrations)
      .where(eq(registrations.deviceHash, deviceHash)).limit(1);
    if (!remaining.length) await tx.delete(devices).where(eq(devices.deviceHash, deviceHash));
  });
}
export async function listUpdatedPasses(deviceId: string, since?: number) {
  const rows = await db.select({ serial: passes.serial, revision: passes.revision })
    .from(registrations).innerJoin(passes, eq(registrations.serial, passes.serial))
    .where(eq(registrations.deviceHash, digest(deviceId)));
  const updated = since === undefined ? rows : rows.filter(row => row.revision > since);
  if (!updated.length) return null;
  return { serialNumbers: updated.map(row => row.serial),
    lastUpdated: String(Math.max(...rows.map(row => row.revision))) };
}

/** CAS avoids a slow provider response overwriting a newer render. The lock orders committed revision tags. */
export async function commitPassContent(pass: CustomerWalletPass, contentHash: string) {
  if (pass.contentHash === contentHash) return pass;
  return db.transaction(async tx => {
    await tx.execute(revisionLock);
    const [updated] = await tx.update(passes).set({ contentHash,
      revision: sql`nextval(pg_get_serial_sequence('customer_wallet_passes', 'revision'))` })
      .where(and(eq(passes.serial, pass.serial), eq(passes.revision, pass.revision))).returning();
    return updated ?? (await tx.select().from(passes).where(eq(passes.serial, pass.serial)))[0];
  });
}

export async function claimUpdateWork() {
  return db.transaction(async tx => {
    const due = await tx.select().from(passes).where(and(
      lte(passes.nextCheckAt, new Date()),
      or(isNull(passes.leaseUntil), lte(passes.leaseUntil, new Date())),
      sql`EXISTS (SELECT 1 FROM customer_wallet_registrations r WHERE r.serial = ${passes.serial})`,
    )).orderBy(passes.nextCheckAt).limit(1).for("update", { skipLocked: true });
    if (due.length) await tx.update(passes).set({ leaseUntil: new Date(Date.now() + 120_000) })
      .where(inArray(passes.serial, due.map(pass => pass.serial)));
    return due;
  });
}
export async function passDevices(serial: string) {
  return db.select({ deviceHash: devices.deviceHash, pushTokenEncrypted: devices.pushTokenEncrypted })
    .from(registrations).innerJoin(devices, eq(devices.deviceHash, registrations.deviceHash))
    .where(eq(registrations.serial, serial));
}
export async function renewUpdateLease(serial: string) {
  await db.update(passes).set({ leaseUntil: new Date(Date.now() + 120_000) }).where(eq(passes.serial, serial));
}
export async function removeInvalidDevice(deviceHash: string, oldToken: string) {
  // Do not delete a newly re-registered token when an older APNs attempt fails.
  await db.delete(devices).where(and(eq(devices.deviceHash, deviceHash), eq(devices.pushTokenEncrypted, oldToken)));
}
export async function finishUpdateWork(serial: string, revision: number, failures: number) {
  const delay = failures ? Math.min(60 * 60_000, 30_000 * 2 ** Math.min(failures, 7)) : 2 * 60_000;
  await db.update(passes).set({ leaseUntil: null, failures, nextCheckAt: new Date(Date.now() + delay),
    ...(failures ? {} : { notifiedRevision: revision }) }).where(eq(passes.serial, serial));
}

/** Best-effort dirty hint. Periodic reconciliation covers inserts, plan/group changes and missed hints. */
export async function queueWalletMembershipRefresh(customerId: number) {
  try {
    // Prioritize an actual membership change ahead of routine reconciliations.
    await db.update(passes).set({ nextCheckAt: new Date(0) }).where(eq(passes.customerId, customerId));
  } catch {
    // A Wallet outage must never undo a membership/payment operation.
    logger.warn("Wallet membership refresh could not be queued; periodic reconciliation will retry");
  }
  try {
    const googleWallet = await import("./google-wallet-store");
    await googleWallet.queueGoogleWalletRefresh(customerId);
  } catch {
    // Google Wallet is an independent display mirror; never couple it to billing.
    logger.warn("Google Wallet refresh could not be queued; periodic reconciliation will retry");
  }
}
