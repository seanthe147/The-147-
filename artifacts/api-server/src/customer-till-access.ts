import { eq, or } from "drizzle-orm";
import { customerTillReferences } from "@workspace/db/schema";
import { db, storage } from "./storage";
import { SquareError } from "./square";
import { ensureSquareCustomerIdentity } from "./customer-square-identity";
import { publicCustomerTillCode } from "./customer-till-public";
import { tillStore } from "./customer-till-store";
import { findSquareCustomersForTill, getSquareCustomer, searchSquareCustomerReference, setSquareCustomerReference } from "./square";
import {
  customerTillCode, groupCustomerTillCode, parseTillPilot, parseTillTestAccounts, TillCodeError,
  type TillCustomer, type TillReservation,
} from "./customer-till-code-core";

async function reservation(customerId: number, squareCustomerId: string): Promise<TillReservation | null> {
  const records = await db.select().from(customerTillReferences).where(or(
    eq(customerTillReferences.customerId, customerId), eq(customerTillReferences.squareCustomerId, squareCustomerId),
  )).limit(2);
  if (records.length > 1) throw new TillCodeError(409, "Conflicting customer code links need staff review.");
  return records[0] ?? null;
}

/** Shared by app and Wallet. Portal roles and client-supplied groups are never consulted. */
export async function customerTillAccess(customer: TillCustomer & { name?: string }, provision: boolean) {
  const pilot = parseTillPilot(process.env.CUSTOMER_TILL_PILOT);
  const square = {
    getCustomer: getSquareCustomer, searchReference: searchSquareCustomerReference, setReference: setSquareCustomerReference,
  };
  const mode = process.env.CUSTOMER_TILL_ROLLOUT;
  if (mode === "off") {
    if (provision) throw new TillCodeError(403, "Customer QR setup is temporarily disabled.");
    return { eligible: false, reference: null };
  }
  if (pilot?.customerId === customer.id) {
    return { ...await customerTillCode(pilot, customer, provision, square), membershipType: null };
  }
  if (mode === "all") {
    const guardedStore = {
      ...tillStore,
      reserve: async (op: Parameters<typeof tillStore.reserve>[0]) => {
        if (pilot && (op.reference === pilot.reference || op.squareCustomerId === pilot.squareCustomerId)) {
          throw new TillCodeError(409, "This Square profile is reserved for another account. Ask staff to review it.");
        }
        return tillStore.reserve(op);
      },
    };
    return publicCustomerTillCode(customer, provision, {
      ...square, ...guardedStore,
      getCustomer: async id => {
        try { return await getSquareCustomer(id); }
        catch (error) {
          if (error instanceof SquareError && error.statusCode === 404) {
            throw new TillCodeError(409, "Your Square customer record may have been merged or removed. Ask staff to review your account link.");
          }
          throw error;
        }
      },
      findCustomers: findSquareCustomersForTill,
      create: (_name, _email, reference, idempotencyKey) =>
        ensureSquareCustomerIdentity(customer.id, { reference, idempotencyKey }),
    });
  }
  // Preserve the approved cohort by default; general access always needs an explicit switch.
  if (process.env.CUSTOMER_TILL_ROLLOUT && process.env.CUSTOMER_TILL_ROLLOUT !== "vip_staff") {
    if (provision) throw new TillCodeError(403, "Customer QR setup is not enabled for your account.");
    return { eligible: false, reference: null, membershipType: null };
  }
  return groupCustomerTillCode(customer, provision, {
    ...square,
    testAccounts: parseTillTestAccounts(process.env.CUSTOMER_TILL_TEST_ACCOUNTS),
    findCustomers: findSquareCustomersForTill,
    allowedGroups: async () => {
      const plans = await storage.getMembershipPlans(true);
      return plans.filter(plan =>
        ["vip", "staff", "staff_internal", "platinum"].includes(plan.tier.toLowerCase()) && !!plan.squareCustomerGroupId,
      ).map(plan => ({ id: plan.squareCustomerGroupId!, name: plan.name }));
    },
    getReservation: reservation,
    reserve: async record => {
      const [inserted] = await db.insert(customerTillReferences).values(record).onConflictDoNothing().returning();
      const saved = inserted ?? await reservation(record.customerId, record.squareCustomerId);
      if (!saved) throw new TillCodeError(409, "This customer reference is already reserved. Ask staff to review it.");
      return saved;
    },
  });
}

/** Manager review path: inspect an existing all-customer QR operation only. */
export async function inspectCustomerTillOperation(customer: TillCustomer & { name?: string }) {
  const forbiddenMutation = async (): Promise<never> => {
    throw new Error("Read-only customer QR inspection attempted a mutation.");
  };
  return publicCustomerTillCode(customer, false, {
    emailHash: tillStore.emailHash,
    load: tillStore.load,
    reserve: forbiddenMutation,
    claim: forbiddenMutation,
    bind: (account, operation, squareId) => tillStore.bind(account, operation, squareId, false),
    getCustomer: async id => {
      try { return await getSquareCustomer(id); }
      catch (error) {
        if (error instanceof SquareError && error.statusCode === 404) {
          throw new TillCodeError(409, "Your Square customer record may have been merged or removed. Ask staff to review your account link.");
        }
        throw error;
      }
    },
    searchReference: searchSquareCustomerReference,
    setReference: forbiddenMutation,
    findCustomers: findSquareCustomersForTill,
    create: forbiddenMutation,
  });
}
