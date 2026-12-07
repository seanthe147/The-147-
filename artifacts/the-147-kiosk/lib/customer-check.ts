import type { KioskCustomerCheck } from "@workspace/api-client-react";

export function parseCustomerCheck(value: unknown): KioskCustomerCheck | null {
  if (!value || typeof value !== "object") return null;
  const result = value as Partial<KioskCustomerCheck>;
  if (result.eligible !== true || typeof result.discountPercent !== "number" ||
      !Number.isFinite(result.discountPercent) || result.discountPercent < 0 || result.discountPercent > 100 ||
      typeof result.loyaltyEligible !== "boolean") return null;
  return { eligible: true, discountPercent: result.discountPercent, loyaltyEligible: result.loyaltyEligible };
}

/** Ignore lookups from a previous customer/session and gate checkout synchronously. */
export function createCustomerCheckSequence() {
  let generation = 0;
  let pending: number | null = null;
  return {
    begin() { pending = ++generation; return pending; },
    invalidate() { generation++; pending = null; },
    isCurrent(token: number) { return token === pending; },
    isPending() { return pending !== null; },
    finish(token: number) {
      if (pending !== token) return false;
      pending = null; return true;
    },
  };
}
