import { and, eq, isNull, or } from "drizzle-orm";
import { customerTillReferences, customers } from "@workspace/db/schema";
import { db, storage } from "./storage";
import { SquareError } from "./square";
import { ensureSquareCustomerIdentity } from "./customer-square-identity";
import { publicCustomerTillCode } from "./customer-till-public";
import { tillStore } from "./customer-till-store";
import { verifyCustomerTillEntitlements } from "./customer-till-eligibility";
import { readLoyalty } from "./loyalty-read";
import {
  findSquareCustomersForTill, getLoyaltyAccount, getLoyaltyProgram, getSquareCustomer, isConfigured as isSquareConfigured,
  searchIssuedRewards, searchLoyaltyAccount, searchLoyaltyAccountByCustomerId, searchLoyaltyEvents,
  searchSquareCustomerByEmail, searchSquareCustomerReference, setSquareCustomerReference,
} from "./square";
import {
  customerTillCode, groupCustomerTillCode, parseTillPilot, TillCodeError,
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
  const denied = () => {
    if (provision) {
      throw new TillCodeError(403, "Customer QR access is for enrolled Rewards customers or active members.");
    }
    return { eligible: false, reference: null, membershipType: null };
  };
  if (mode === "off") {
    if (provision) throw new TillCodeError(403, "Customer QR setup is temporarily disabled.");
    return { eligible: false, reference: null };
  }
  if (!customer.emailVerified) {
    if (provision) throw new TillCodeError(403, "Verify your email before setting up your customer QR code.");
    return { eligible: false, reference: null, verificationRequired: true };
  }
  if (mode && !["all", "vip_staff", "pilot"].includes(mode)) return denied();
  if (mode === "pilot" && pilot?.customerId !== customer.id) return denied();

  const groupDependencies = {
    ...square,
    findCustomers: findSquareCustomersForTill,
    allowedGroups: async () => (await storage.getMembershipPlans(true))
      .filter(plan => !!plan.squareCustomerGroupId)
      .map(plan => ({ id: plan.squareCustomerGroupId!, name: plan.name })),
    getReservation: reservation,
    reserve: async (record: TillReservation) => {
      const [inserted] = await db.insert(customerTillReferences).values(record).onConflictDoNothing().returning();
      const saved = inserted ?? await reservation(record.customerId, record.squareCustomerId);
      if (!saved) throw new TillCodeError(409, "This customer reference is already reserved. Ask staff to review it.");
      await db.update(customers)
        .set({ squareCustomerId: saved.squareCustomerId })
        .where(and(eq(customers.id, saved.customerId), isNull(customers.squareCustomerId)));
      return saved;
    },
  };

  const { subscription, activeMembership, squareGroupMember, eligibility } = await verifyCustomerTillEntitlements({
    emailVerified: customer.emailVerified,
    getSubscription: () => storage.getMembershipSubscriptionByCustomer(customer.id),
    checkSquareGroup: async () => isSquareConfigured()
      ? (await groupCustomerTillCode(customer, false, groupDependencies)).eligible
      : false,
    checkLoyalty: async () => {
      if (!isSquareConfigured()) return false;
      const program = await getLoyaltyProgram();
      if (program?.status === "ACTIVE") {
        const loyalty = await readLoyalty({
          id: customer.id,
          email: customer.email,
          phone: customer.phone ?? null,
          squareLoyaltyAccountId: customer.squareLoyaltyAccountId ?? null,
        }, {
          getSetting: key => storage.getSetting(key),
          setSetting: (key, value) => storage.setSetting(key, value),
          setSquareLoyaltyAccountId: (id, accountId) => storage.setSquareLoyaltyAccountId(id, accountId),
          getLoyaltyAccount,
          searchLoyaltyAccount,
          searchSquareCustomerByEmail,
          searchLoyaltyAccountByCustomerId,
          searchLoyaltyEvents,
          searchIssuedRewards,
        });
        return loyalty.account?.program_id === program.id;
      }
      return false;
    },
  });
  if (eligibility === "unavailable") {
    throw new TillCodeError(503, "We could not verify your membership or Rewards status. Please try again shortly.");
  }
  if (eligibility !== "eligible") return denied();

  if (pilot?.customerId === customer.id) {
    return { ...await customerTillCode(pilot, customer, provision, square), membershipType: null };
  }
  // Keep the existing mapped Square-member path and its stable references.
  if (squareGroupMember) return groupCustomerTillCode(customer, provision, groupDependencies);

  const publicStore = {
    ...tillStore,
    reserve: async (op: Parameters<typeof tillStore.reserve>[0]) => {
      if (pilot && (op.reference === pilot.reference || op.squareCustomerId === pilot.squareCustomerId)) {
        throw new TillCodeError(409, "This Square profile is reserved for another account. Ask staff to review it.");
      }
      return tillStore.reserve(op);
    },
  };
  const result = await publicCustomerTillCode(customer, provision, {
    ...square, ...publicStore,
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
  return {
    ...result,
    membershipType: activeMembership ? subscription?.plan?.name ?? null : null,
  };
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
