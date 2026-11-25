import { randomBytes, randomUUID } from "node:crypto";
import { TillCodeError, type TillCustomer, type TillDependencies, type SquareTillCustomer } from "./customer-till-code-core";

export type TillOperation = {
  customerId: number; reference: string; squareCustomerId: string | null;
  emailHash: string; idempotencyKey: string; phase: string;
};
export type PublicTillDependencies = TillDependencies & {
  emailHash: (email: string) => string;
  load: (id: number) => Promise<TillOperation | null>;
  reserve: (op: TillOperation) => Promise<TillOperation>;
  bind: (customer: TillCustomer, op: TillOperation, squareId: string, persist: boolean) => Promise<void>;
  claim: (id: number, phase: "create_sent" | "reference_sent") => Promise<boolean>;
  findCustomers: (email: string) => Promise<SquareTillCustomer[]>;
  create: (name: string, email: string, reference: string, key: string) => Promise<SquareTillCustomer>;
};
const review = () => new TillCodeError(409, "Your Square account link or existing reference needs staff review. Nothing has been replaced.");
const pending = () => new TillCodeError(503, "Square has not confirmed your setup. Try again shortly. If this continues, ask staff to review it.");
const validReference = (value: string) => /^[A-Za-z0-9_-]{8,64}$/.test(value);

/** All-customer provisioning. A durable sent marker precedes every provider mutation. */
export async function publicCustomerTillCode(customer: TillCustomer & { name?: string }, provision: boolean, deps: PublicTillDependencies) {
  if (!customer.emailVerified) {
    if (provision) throw new TillCodeError(403, "Verify your email in Account before setting up your till code.");
    return { eligible: false, reference: null, verificationRequired: true };
  }
  const email = customer.email.trim().toLowerCase();
  let op = await deps.load(customer.id);
  if (op && op.emailHash !== deps.emailHash(email)) throw review();
  // A new customer can see the shortcut without creating/linking anything.
  if (!provision && !op) return { eligible: true, reference: null };
  const verify = (record: SquareTillCustomer) => {
    if (!record || !/^[A-Za-z0-9_-]{10,64}$/.test(record.id) ||
        record.email_address?.trim().toLowerCase() !== email) throw review();
    return record;
  };
  const linkedId = op?.squareCustomerId || customer.squareCustomerId;
  let current: SquareTillCustomer | undefined;
  if (linkedId) {
    current = verify(await deps.getCustomer(linkedId));
    // Merges must be reviewed, not silently transferred to a new owner.
    if (current.id !== linkedId) throw review();
  } else {
    const matches = await deps.findCustomers(email);
    if (matches.length > 1) throw new TillCodeError(409, "More than one Square account matches your verified email. Ask staff to review or merge them.");
    if (matches.length) current = verify(await deps.getCustomer(matches[0].id));
  }
  if (!op) {
    const reference = current?.reference_id || `147-${randomBytes(18).toString("hex")}`;
    if (!validReference(reference)) throw review();
    op = await deps.reserve({ customerId: customer.id, reference, squareCustomerId: current?.id ?? null,
      emailHash: deps.emailHash(email), idempotencyKey: randomUUID(), phase: "reserved" });
    if (op.emailHash !== deps.emailHash(email) || (op.squareCustomerId && op.squareCustomerId !== current?.id)) throw review();
  }
  if (!current) {
    if (!provision) {
      // A sent create may have committed even if the response was lost and
      // Square's email search has not caught up yet. Reconcile by the
      // reserved reference only; never claim the phase or create on a read.
      const recovered = await deps.searchReference(op.reference);
      if (recovered.length > 1) throw review();
      if (recovered.length) current = verify(await deps.getCustomer(recovered[0].id));
      else return { eligible: true, reference: null };
    }
  }
  if (!current) {
    // Recover lost create responses using the reserved reference, never another create.
    const recovered = await deps.searchReference(op.reference);
    if (recovered.length > 1) throw review();
    if (recovered.length) current = verify(await deps.getCustomer(recovered[0].id));
    if (provision && !current && op.phase === "reserved" && await deps.claim(customer.id, "create_sent")) {
      try { current = verify(await deps.create(customer.name?.trim() || "Customer", email, op.reference, op.idempotencyKey)); }
      catch (error) {
        if (error instanceof TillCodeError && error.status === 409) throw error;
        const matches = await deps.searchReference(op.reference);
        if (matches.length === 1) current = verify(await deps.getCustomer(matches[0].id));
      }
    }
    if (!current) throw pending();
  }
  if (op.squareCustomerId && op.squareCustomerId !== current.id) throw review();
  if (current.reference_id && current.reference_id !== op.reference) throw review();
  const assertReference = async (record: SquareTillCustomer) => {
    verify(record);
    if (record.id !== current!.id || (record.reference_id && record.reference_id !== op!.reference)) throw review();
    const matches = await deps.searchReference(op!.reference);
    if (matches.some(match => match.id !== record.id)) throw review();
  };
  await assertReference(current);
  await deps.bind(customer, op, current.id, provision);
  if (current.reference_id === op.reference) return { eligible: true, reference: op.reference };
  if (!provision) return { eligible: true, reference: null };
  if (!Number.isSafeInteger(current.version)) throw pending();
  if (await deps.claim(customer.id, "reference_sent")) {
    try { await deps.setReference(current.id, op.reference, current.version!); }
    catch { /* An ambiguous result is reconciled read-only, including on future retries. */ }
  }
  const confirmed = await deps.getCustomer(current.id);
  await assertReference(confirmed);
  if (confirmed.reference_id !== op.reference) throw pending();
  return { eligible: true, reference: op.reference };
}
