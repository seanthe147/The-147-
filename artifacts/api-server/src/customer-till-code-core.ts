import { randomBytes } from "node:crypto";

/** Static identification only: never a payment credential or membership entitlement. */
export type TillPilot = { customerId: number; squareCustomerId: string; reference: string };
export type TillCustomer = { id: number; email: string; emailVerified: boolean; squareCustomerId: string | null };
export type SquareTillCustomer = { id: string; email_address?: string; reference_id?: string; version?: number; group_ids?: string[] };
export type TillDependencies = {
  getCustomer: (id: string) => Promise<SquareTillCustomer>;
  searchReference: (reference: string) => Promise<SquareTillCustomer[]>;
  setReference: (id: string, reference: string, version: number) => Promise<void>;
};
export class TillCodeError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export function parseTillPilot(value: string | undefined): TillPilot | null {
  if (!value) return null;
  const p = JSON.parse(value);
  if (!Number.isSafeInteger(p.customerId) || p.customerId < 1 ||
      !/^[A-Z0-9]{10,32}$/.test(p.squareCustomerId) ||
      !/^[A-Za-z0-9_-]{8,64}$/.test(p.reference)) {
    throw new Error("Invalid till pilot configuration");
  }
  return p;
}

export async function customerTillCode(
  pilot: TillPilot | null, customer: TillCustomer, provision: boolean, square: TillDependencies,
) {
  if (!pilot || customer.id !== pilot.customerId) {
    if (provision) throw new TillCodeError(403, "This pilot is not enabled for your account.");
    return { eligible: false, reference: null };
  }
  if (!customer.emailVerified || !customer.squareCustomerId) {
    throw new TillCodeError(409, "Ask staff to check your verified Square account link.");
  }
  // Square may resolve a merged historical ID to the surviving record.
  const current = await square.getCustomer(customer.squareCustomerId);
  if (current.id !== pilot.squareCustomerId ||
      current.email_address?.trim().toLowerCase() !== customer.email.trim().toLowerCase()) {
    throw new TillCodeError(409, "Your Square account link needs staff review.");
  }
  const assertReference = async (record: SquareTillCustomer) => {
    if (record.reference_id && record.reference_id !== pilot.reference) {
      throw new TillCodeError(409, "An existing Square reference needs staff review. It has not been changed.");
    }
    const matches = await square.searchReference(pilot.reference);
    if (matches.some(c => c.id !== pilot.squareCustomerId)) {
      throw new TillCodeError(409, "This reference is already in use. Ask staff to review it.");
    }
    return matches;
  };
  await assertReference(current);
  if (current.reference_id === pilot.reference) return { eligible: true, reference: pilot.reference };
  if (!provision) return { eligible: true, reference: null };
  if (!Number.isSafeInteger(current.version)) {
    throw new TillCodeError(409, "Square could not confirm the profile version. Please try again.");
  }
  // The reference is reserved durably in server configuration BEFORE this call.
  // Every instance/retry writes the same value; optimistic version prevents overwrites.
  try {
    await square.setReference(current.id, pilot.reference, current.version!);
  } catch {
    // A timeout can mean the update succeeded. Read, never invent another code.
    const recovered = await square.getCustomer(current.id);
    await assertReference(recovered);
    if (recovered.reference_id === pilot.reference) return { eligible: true, reference: pilot.reference };
    throw new TillCodeError(503, "Square could not confirm your code. Please try again shortly.");
  }
  const confirmed = await square.getCustomer(current.id);
  await assertReference(confirmed);
  if (confirmed.reference_id !== pilot.reference) throw new TillCodeError(503, "Square has not confirmed your code yet.");
  return { eligible: true, reference: pilot.reference };
}

export type TillReservation = { customerId: number; squareCustomerId: string; reference: string };
export type TillTestAccount = { customerId: number; squareCustomerId: string };

/** Operator-approved QR testers only; this never grants a membership or discount. */
export function parseTillTestAccounts(value: string | undefined): TillTestAccount[] {
  if (!value) return [];
  const accounts: unknown = JSON.parse(value);
  if (!Array.isArray(accounts) || accounts.length > 20 ||
      accounts.some(account => !account || !Number.isSafeInteger(account.customerId) ||
        account.customerId < 1 || typeof account.squareCustomerId !== "string" ||
        !/^[A-Za-z0-9_-]{10,64}$/.test(account.squareCustomerId)) ||
      new Set(accounts.map(account => account.customerId)).size !== accounts.length ||
      new Set(accounts.map(account => account.squareCustomerId)).size !== accounts.length) {
    throw new Error("Invalid QR test account configuration");
  }
  return accounts.map(({ customerId, squareCustomerId }) => ({ customerId, squareCustomerId }));
}

export type GroupTillDependencies = TillDependencies & {
  testAccounts?: TillTestAccount[];
  findCustomers: (email: string) => Promise<SquareTillCustomer[]>;
  allowedGroups: () => Promise<Array<{ id: string; name: string }>>;
  getReservation: (customerId: number, squareCustomerId: string) => Promise<TillReservation | null>;
  reserve: (reservation: TillReservation) => Promise<TillReservation>;
};
const validReference = (reference: string) => /^[A-Za-z0-9_-]{8,64}$/.test(reference);

/** VIP/Staff/Platinum and individually approved testers. Reads never create or link records. */
export async function groupCustomerTillCode(customer: TillCustomer, provision: boolean, deps: GroupTillDependencies) {
  const disabled = () => {
    if (provision) throw new TillCodeError(403, "A verified customer account in a mapped Square VIP, Staff or Platinum group, or approved QR test access, is required.");
    return { eligible: false, reference: null, membershipType: null };
  };
  if (!customer.emailVerified) return disabled();
  const testAccount = deps.testAccounts?.find(account => account.customerId === customer.id);
  let current: SquareTillCustomer;
  if (customer.squareCustomerId) {
    current = await deps.getCustomer(customer.squareCustomerId);
  } else if (testAccount) {
    // An individually approved tester has an operator-pinned Square identity.
    // Verify that profile's exact email below instead of choosing among
    // duplicate email matches or changing the app account's canonical link.
    current = await deps.getCustomer(testAccount.squareCustomerId);
  } else {
    const matches = await deps.findCustomers(customer.email.trim().toLowerCase());
    if (!matches.length) return disabled(); // Group members must already exist in Square.
    if (matches.length !== 1) throw new TillCodeError(409, "More than one Square account matches your email. Ask staff to check your account link.");
    // Read again for current group membership, identity and optimistic version.
    current = await deps.getCustomer(matches[0].id);
  }
  const verify = async (record: SquareTillCustomer) => {
    if (!record?.id || !/^[A-Za-z0-9_-]{10,64}$/.test(record.id) ||
        record.email_address?.trim().toLowerCase() !== customer.email.trim().toLowerCase()) {
      throw new TillCodeError(409, "Your Square account link needs staff review.");
    }
    const groups = await deps.allowedGroups();
    const group = groups.find(group => record.group_ids?.includes(group.id));
    const approvedTestAccount = testAccount?.squareCustomerId === record.id;
    // Test access must never display a membership the customer does not actually have.
    return group ? { membershipType: group.name } : approvedTestAccount ? { membershipType: null } : null;
  };
  const access = await verify(current);
  if (!access) return disabled();
  const { membershipType } = access;
  const stored = await deps.getReservation(customer.id, current.id);
  if (stored && (stored.customerId !== customer.id || stored.squareCustomerId !== current.id)) {
    throw new TillCodeError(409, "Your customer code is linked to another account. Ask staff to review it.");
  }
  const assertReference = async (reference: string, record: SquareTillCustomer) => {
    if (!validReference(reference) || (record.reference_id && record.reference_id !== reference)) {
      throw new TillCodeError(409, "An existing Square reference needs staff review. It has not been changed.");
    }
    const matches = await deps.searchReference(reference);
    if (matches.some(match => match.id !== current.id)) {
      throw new TillCodeError(409, "This reference is already in use. Ask staff to review it.");
    }
  };
  if (stored) await assertReference(stored.reference, current);
  if (!provision) {
    return { eligible: true, reference: stored && current.reference_id === stored.reference ? stored.reference : null, membershipType };
  }
  const candidate = stored?.reference || current.reference_id || `147-${randomBytes(18).toString("hex")}`;
  await assertReference(candidate, current);
  // Unique constraints on customer, Square identity and reference arbitrate across instances.
  const reserved = await deps.reserve({ customerId: customer.id, squareCustomerId: current.id, reference: candidate });
  if (reserved.customerId !== customer.id || reserved.squareCustomerId !== current.id) {
    throw new TillCodeError(409, "Your customer code is linked to another account. Ask staff to review it.");
  }
  await assertReference(reserved.reference, current);
  if (current.reference_id === reserved.reference) return { eligible: true, reference: reserved.reference, membershipType };
  if (!Number.isSafeInteger(current.version)) throw new TillCodeError(409, "Square could not confirm the profile version. Please try again.");
  try {
    await deps.setReference(current.id, reserved.reference, current.version!);
  } catch {
    // A write timeout may have committed. Never replace the durable reservation.
    const recovered = await deps.getCustomer(current.id);
    if (recovered.id !== current.id || !(await verify(recovered))) return disabled();
    await assertReference(reserved.reference, recovered);
    if (recovered.reference_id === reserved.reference) return { eligible: true, reference: reserved.reference, membershipType };
    throw new TillCodeError(503, "Square could not confirm your code. Please try again shortly.");
  }
  const confirmed = await deps.getCustomer(current.id);
  if (confirmed.id !== current.id || !(await verify(confirmed))) return disabled();
  await assertReference(reserved.reference, confirmed);
  if (confirmed.reference_id !== reserved.reference) throw new TillCodeError(503, "Square has not confirmed your code yet.");
  return { eligible: true, reference: reserved.reference, membershipType };
}
