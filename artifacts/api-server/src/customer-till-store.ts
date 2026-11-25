import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { customerTillOperations, customerTillReferences, customerSquareIdentities, customers, membershipSubscriptions } from "@workspace/db/schema";
import { db } from "@workspace/db";
import { hashEmail } from "./encryption";
import { TillCodeError, type TillCustomer } from "./customer-till-code-core";
import type { TillOperation } from "./customer-till-public";
import { knownSquareId } from "./customer-square-identity";

const conflict = () => new TillCodeError(409, "This customer code or Square link needs staff review. Nothing has been replaced.");
export const tillStore = {
  emailHash: hashEmail,
  async load(id: number): Promise<TillOperation | null> {
    const [op] = await db.select().from(customerTillOperations).where(eq(customerTillOperations.customerId, id));
    if (op) return op;
    const [legacy] = await db.select().from(customerTillReferences).where(eq(customerTillReferences.customerId, id));
    if (!legacy) return null;
    const [customer] = await db.select().from(customers).where(eq(customers.id, id));
    if (!customer?.emailHash) throw conflict();
    return { ...legacy, emailHash: customer.emailHash, idempotencyKey: `legacy-${id}`, phase: "legacy" };
  },
  async reserve(op: TillOperation): Promise<TillOperation> {
    try {
      await db.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
        const legacy = await tx.select().from(customerTillReferences).where(or(
          eq(customerTillReferences.reference, op.reference),
          ...(op.squareCustomerId ? [eq(customerTillReferences.squareCustomerId, op.squareCustomerId)] : []),
        ));
        if (legacy.some(r => r.customerId !== op.customerId)) throw conflict();
        await tx.insert(customerTillOperations).values(op).onConflictDoNothing();
      });
      const saved = await tillStore.load(op.customerId);
      if (!saved) throw conflict();
      return saved;
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw conflict();
      throw error;
    }
  },
  async claim(id: number, phase: "create_sent" | "reference_sent") {
    return db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
      const [customer] = await tx.select().from(customers).where(eq(customers.id, id)).for("update");
      const [op] = await tx.select().from(customerTillOperations).where(eq(customerTillOperations.customerId, id));
      if (!op || (op.phase !== "reserved" && !(phase === "reference_sent" && op.phase === "create_sent" && op.squareCustomerId))) return false;
      if (!customer?.emailVerified || customer.emailHash !== op.emailHash ||
          (customer.expiresAt && customer.expiresAt.getTime() <= Date.now()) ||
          (phase === "create_sent" && (customer.squareCustomerId || op.squareCustomerId)) ||
          (phase === "reference_sent" && customer.squareCustomerId !== op.squareCustomerId)) throw conflict();
      return (await tx.update(customerTillOperations).set({ phase }).where(and(
        eq(customerTillOperations.customerId, id), eq(customerTillOperations.phase, op.phase),
      )).returning()).length === 1;
    });
  },
  async bind(customer: TillCustomer, op: TillOperation, squareId: string, persist: boolean) {
    // Only local ownership checks and writes under this short lock. No provider calls.
    await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(147383)`);
      const [fresh] = await tx.select().from(customers).where(eq(customers.id, customer.id)).for("update");
      if (!fresh?.emailVerified || fresh.emailHash !== op.emailHash ||
          (fresh.expiresAt && fresh.expiresAt.getTime() <= Date.now()) ||
          (fresh.squareCustomerId && fresh.squareCustomerId !== squareId)) throw conflict();
      const owners = await tx.select({ id: customers.id }).from(customers).where(and(
        eq(customers.squareCustomerId, squareId), ne(customers.id, customer.id),
      )).limit(1);
      const subscriptions = await tx.select({ id: membershipSubscriptions.id }).from(membershipSubscriptions).where(and(
        eq(membershipSubscriptions.squareCustomerId, squareId),
        or(ne(membershipSubscriptions.customerId, customer.id), isNull(membershipSubscriptions.customerId)),
      )).limit(1);
      const refs = await tx.select().from(customerTillReferences).where(or(
        eq(customerTillReferences.customerId, customer.id), eq(customerTillReferences.squareCustomerId, squareId),
        eq(customerTillReferences.reference, op.reference),
      ));
      const ops = await tx.select().from(customerTillOperations).where(or(
        eq(customerTillOperations.customerId, customer.id), eq(customerTillOperations.squareCustomerId, squareId),
        eq(customerTillOperations.reference, op.reference),
      ));
      const identities = await tx.select().from(customerSquareIdentities).where(or(
        eq(customerSquareIdentities.customerId, customer.id), eq(customerSquareIdentities.squareCustomerId, squareId),
      ));
      await knownSquareId(tx, customer.id, fresh.squareCustomerId, squareId);
      if (owners.length || subscriptions.length ||
          identities.some(r => r.customerId !== customer.id || (r.squareCustomerId && r.squareCustomerId !== squareId)) ||
          refs.some(r => r.customerId !== customer.id || r.squareCustomerId !== squareId || r.reference !== op.reference) ||
          ops.some(r => r.customerId !== customer.id || (r.squareCustomerId && r.squareCustomerId !== squareId) || r.reference !== op.reference)) throw conflict();
      if (!persist) return;
      await tx.insert(customerTillReferences).values({ customerId: customer.id, squareCustomerId: squareId, reference: op.reference }).onConflictDoNothing();
      await tx.update(customerTillOperations).set({ squareCustomerId: squareId }).where(eq(customerTillOperations.customerId, customer.id));
      await tx.update(customers).set({ squareCustomerId: squareId }).where(eq(customers.id, customer.id));
    });
  },
};
