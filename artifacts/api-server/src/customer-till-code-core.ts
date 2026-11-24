/** Static identification only: never a payment credential or membership entitlement. */
export type TillPilot = { customerId: number; squareCustomerId: string; reference: string };
export type TillCustomer = { id: number; email: string; emailVerified: boolean; squareCustomerId: string | null };
export type SquareTillCustomer = { id: string; email_address?: string; reference_id?: string; version?: number };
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
