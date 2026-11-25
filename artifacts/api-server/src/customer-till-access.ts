import { eq, or } from "drizzle-orm";
import { customerTillReferences } from "@workspace/db/schema";
import { db, storage } from "./storage";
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
export async function customerTillAccess(customer: TillCustomer, provision: boolean) {
  const pilot = parseTillPilot(process.env.CUSTOMER_TILL_PILOT);
  const square = {
    getCustomer: getSquareCustomer, searchReference: searchSquareCustomerReference, setReference: setSquareCustomerReference,
  };
  if (pilot?.customerId === customer.id) {
    return { ...await customerTillCode(pilot, customer, provision, square), membershipType: null };
  }
  // This release enables only this explicitly approved cohort. There is no public/all mode.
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
        ["vip", "staff", "staff_internal"].includes(plan.tier.toLowerCase()) && !!plan.squareCustomerGroupId,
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
