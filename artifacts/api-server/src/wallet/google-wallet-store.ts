import { and, eq, inArray, lte, or, isNull, sql } from "drizzle-orm";
import { customerGoogleWalletPasses as passes, db, type CustomerGoogleWalletPass } from "@workspace/db";
import { decrypt, encrypt } from "../encryption";
import { GoogleWalletError, googleWalletObjectId } from "./google-wallet-core";

const PASS_LEASE_MS = 120_000;
const RECHECK_MS = 15 * 60_000;

export function googlePassObjectId(issuerId: string, reference: string) {
  return googleWalletObjectId(issuerId, reference);
}

/** Reserve the stable object identity before talking to Google's API. */
export async function ensureGoogleWalletPass(customerId: number, issuerId: string, reference: string) {
  const objectId = googlePassObjectId(issuerId, reference);
  return db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(147, ${customerId})`);
    await tx.insert(passes).values({
      objectId, customerId, referenceEncrypted: encrypt(reference),
    }).onConflictDoNothing();
    const rows = await tx.select().from(passes).where(or(eq(passes.customerId, customerId), eq(passes.objectId, objectId))).limit(2);
    const record = rows.length === 1 ? rows[0] : undefined;
    if (!record || record.customerId !== customerId || record.objectId !== objectId ||
        decrypt(record.referenceEncrypted) !== reference) {
      throw new GoogleWalletError(409, "Your Google Wallet pass identity needs staff review.");
    }
    return record;
  });
}

export async function getGoogleWalletPass(objectId: string) {
  return (await db.select().from(passes).where(eq(passes.objectId, objectId)).limit(1))[0];
}

export async function claimGoogleWalletPass(objectId: string): Promise<CustomerGoogleWalletPass | undefined> {
  return db.transaction(async tx => {
    const now = new Date();
    const [pass] = await tx.select().from(passes).where(and(
      eq(passes.objectId, objectId),
      or(isNull(passes.leaseUntil), lte(passes.leaseUntil, now)),
    )).limit(1).for("update", { skipLocked: true });
    if (!pass) return undefined;
    const [claimed] = await tx.update(passes).set({ leaseUntil: new Date(Date.now() + PASS_LEASE_MS) })
      .where(eq(passes.objectId, objectId)).returning();
    return claimed;
  });
}

export async function claimDueGoogleWalletPasses(limit = 10) {
  return db.transaction(async tx => {
    const now = new Date();
    const due = await tx.select().from(passes).where(and(
      lte(passes.nextCheckAt, now),
      or(isNull(passes.leaseUntil), lte(passes.leaseUntil, now)),
    )).orderBy(passes.nextCheckAt).limit(limit).for("update", { skipLocked: true });
    if (!due.length) return [];
    return tx.update(passes).set({ leaseUntil: new Date(Date.now() + PASS_LEASE_MS) })
      .where(inArray(passes.objectId, due.map(pass => pass.objectId))).returning();
  });
}

export async function commitGoogleWalletPassContent(pass: CustomerGoogleWalletPass, contentHash: string) {
  const [updated] = await db.update(passes).set({ contentHash }).where(and(
    eq(passes.objectId, pass.objectId),
    eq(passes.contentHash, pass.contentHash),
  )).returning();
  return !!updated;
}

export async function finishGoogleWalletPass(pass: CustomerGoogleWalletPass, failed: boolean) {
  const failures = failed ? pass.failures + 1 : 0;
  const delay = failed ? Math.min(60 * 60_000, 30_000 * 2 ** Math.min(failures, 7)) : RECHECK_MS;
  await db.update(passes).set({
    leaseUntil: null,
    failures,
    nextCheckAt: new Date(Date.now() + delay),
  }).where(eq(passes.objectId, pass.objectId));
}

export async function queueGoogleWalletRefresh(customerId: number) {
  await db.update(passes).set({ nextCheckAt: new Date(0) }).where(eq(passes.customerId, customerId));
}

export function decryptGoogleWalletReference(pass: CustomerGoogleWalletPass) {
  return decrypt(pass.referenceEncrypted);
}
