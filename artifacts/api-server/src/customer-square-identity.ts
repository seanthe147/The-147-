import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db, customers, customerSquareIdentities as identities, customerTillReferences, customerTillOperations,
  membershipSubscriptions } from "@workspace/db";
import { decrypt, hashEmail } from "./encryption";
import { TillCodeError, type SquareTillCustomer } from "./customer-till-code-core";
import { createSquareCustomer, findSquareCustomersForTill, getSquareCustomer } from "./square";

type Identity = typeof identities.$inferSelect;
export type IdentityProvider = {
  get: (id: string) => Promise<SquareTillCustomer>;
  find: (email: string) => Promise<SquareTillCustomer[]>;
  create: (profile: { name: string; email: string; phone?: string; birthday?: string | null },
    intent: Identity) => Promise<SquareTillCustomer>;
};
const provider: IdentityProvider = {
  get: getSquareCustomer, find: findSquareCustomersForTill,
  create: (profile, intent) => createSquareCustomer(profile.name, profile.email, profile.phone, profile.birthday,
    { idempotencyKey: intent.idempotencyKey, reference: intent.creationReference ?? undefined }),
};
const review = () => new TillCodeError(409, "Your Square customer link needs staff review. The existing link has not been replaced.");
const pending = () => new TillCodeError(503, "Square has not confirmed your customer profile. Please try again shortly, or ask staff to review it.");

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function account(tx: Transaction, id: number, expectedHash?: string) {
  const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for("update");
  if (!customer?.emailVerified || (expectedHash && customer.emailHash !== expectedHash) ||
      (customer.expiresAt && customer.expiresAt.getTime() <= Date.now())) throw review();
  return customer;
}
export async function knownSquareId(tx: Transaction, customerId: number, ...pinned: Array<string | null>) {
  const references = await tx.select({ id: customerTillReferences.squareCustomerId }).from(customerTillReferences)
    .where(eq(customerTillReferences.customerId, customerId));
  const qr = await tx.select({ id: customerTillOperations.squareCustomerId }).from(customerTillOperations)
    .where(eq(customerTillOperations.customerId, customerId));
  const memberships = await tx.select({ id: membershipSubscriptions.squareCustomerId }).from(membershipSubscriptions)
    .where(and(eq(membershipSubscriptions.customerId, customerId), isNotNull(membershipSubscriptions.squareCustomerId)));
  const ids = new Set([...pinned, ...references.map(r => r.id), ...qr.map(r => r.id), ...memberships.map(r => r.id)].filter(Boolean));
  if (ids.size > 1) throw review();
  return [...ids][0] ?? null;
}

/** Every application-side Square link writer uses this lock/check; provider I/O stays outside it. */
export async function linkSquareCustomerIdentity(customerId: number, squareId: string, expectedHash?: string) {
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
    const customer = await account(tx, customerId, expectedHash);
    if (customer.squareCustomerId && customer.squareCustomerId !== squareId) throw review();
    const owners = await tx.select({ id: customers.id }).from(customers).where(and(
      eq(customers.squareCustomerId, squareId), ne(customers.id, customerId),
    )).limit(1);
    const subscriptions = await tx.select({ id: membershipSubscriptions.id }).from(membershipSubscriptions).where(and(
      eq(membershipSubscriptions.squareCustomerId, squareId),
      or(ne(membershipSubscriptions.customerId, customerId), isNull(membershipSubscriptions.customerId)),
    )).limit(1);
    const intents = await tx.select().from(identities).where(or(eq(identities.customerId, customerId), eq(identities.squareCustomerId, squareId)));
    if (await knownSquareId(tx, customerId, customer.squareCustomerId, squareId,
      ...intents.filter(r => r.customerId === customerId).map(r => r.squareCustomerId)) !== squareId) throw review();
    const references = await tx.select().from(customerTillReferences).where(or(
      eq(customerTillReferences.customerId, customerId), eq(customerTillReferences.squareCustomerId, squareId),
    ));
    const qr = await tx.select().from(customerTillOperations).where(or(
      eq(customerTillOperations.customerId, customerId), eq(customerTillOperations.squareCustomerId, squareId),
    ));
    if (owners.length || subscriptions.length ||
        intents.some(r => r.customerId !== customerId || (r.squareCustomerId && r.squareCustomerId !== squareId)) ||
        references.some(r => r.customerId !== customerId || r.squareCustomerId !== squareId) ||
        qr.some(r => r.customerId !== customerId || (r.squareCustomerId && r.squareCustomerId !== squareId))) throw review();
    await tx.update(customers).set({ squareCustomerId: squareId }).where(eq(customers.id, customerId));
    await tx.update(identities).set({ squareCustomerId: squareId, phase: "linked" }).where(eq(identities.customerId, customerId));
  });
}

/**
 * One durable creation intent for every verified local account, regardless of which feature
 * initiated setup. Sent requests are never replayed. Exact matching is recovery, not name guessing.
 */
export async function ensureSquareCustomerIdentity(customerId: number,
  options: { reference?: string; idempotencyKey?: string } = {}, remote: IdentityProvider = provider) {
  const { customer, intent, linkedId } = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
    const customer = await account(tx, customerId);
    const emailHash = hashEmail(decrypt(customer.email));
    if (customer.emailHash !== emailHash) throw review();
    await tx.insert(identities).values({
      customerId, emailHash, idempotencyKey: options.idempotencyKey ?? randomUUID(),
      creationReference: options.reference ?? null,
    }).onConflictDoNothing();
    const [intent] = await tx.select().from(identities).where(eq(identities.customerId, customerId));
    if (!intent || intent.emailHash !== emailHash ||
        (intent.squareCustomerId && customer.squareCustomerId && intent.squareCustomerId !== customer.squareCustomerId)) throw review();
    const linkedId = await knownSquareId(tx, customerId, customer.squareCustomerId, intent.squareCustomerId);
    return { customer, intent, linkedId };
  });
  const email = decrypt(customer.email).trim().toLowerCase();
  const verify = (record: SquareTillCustomer) => {
    if (!record || !/^[A-Za-z0-9_-]{10,64}$/.test(record.id) ||
        record.email_address?.trim().toLowerCase() !== email) throw review();
    return record;
  };
  let record: SquareTillCustomer | undefined;
  let newlyCreated = false;
  if (linkedId) {
    record = verify(await remote.get(linkedId));
    if (record.id !== linkedId) throw review();
  } else {
    const matches = await remote.find(email);
    if (matches.length > 1) throw new TillCodeError(409, "More than one Square customer uses this email. Ask staff to review or merge them.");
    if (matches.length) record = verify(await remote.get(matches[0].id));
  }
  if (!record) {
    const claimed = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
      const fresh = await account(tx, customerId, intent.emailHash);
      if (await knownSquareId(tx, customerId, fresh.squareCustomerId, intent.squareCustomerId)) return false;
      return (await tx.update(identities).set({ phase: "create_sent" }).where(and(
        eq(identities.customerId, customerId), eq(identities.phase, "reserved"), isNull(identities.squareCustomerId),
      )).returning()).length === 1;
    });
    if (claimed) {
      try {
        record = verify(await remote.create({
          name: decrypt(customer.name), email, phone: customer.phone ? decrypt(customer.phone) : undefined,
          birthday: customer.dateOfBirth ? decrypt(customer.dateOfBirth) : null,
        }, intent));
        newlyCreated = true;
      } catch {
        // Includes lost responses and process restarts: never resend an uncertain creation.
        const matches = await remote.find(email);
        if (matches.length > 1) throw review();
        if (matches.length) record = verify(await remote.get(matches[0].id));
      }
    } else {
      const [saved] = await db.select().from(identities).where(eq(identities.customerId, customerId));
      if (saved?.squareCustomerId) record = verify(await remote.get(saved.squareCustomerId));
    }
    if (!record) throw pending();
  }
  await linkSquareCustomerIdentity(customerId, record.id, intent.emailHash);
  return { ...record, newlyCreated };
}
