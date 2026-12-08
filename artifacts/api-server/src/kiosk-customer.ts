import type { Express, Request } from "express";
import { CheckKioskCustomerBody, CheckKioskCustomerResponse } from "@workspace/api-zod";
import { hasIndependentTillMembership } from "./customer-till-eligibility";
import { validKioskMemberQr } from "./kiosk-member-discount";

type CustomerPlan = {
  name: string;
  active: boolean;
  foodDrinkDiscount?: number | null;
  excludeWithDeals?: boolean;
};
type CustomerRecord = {
  id: number;
  email: string;
  emailVerified: boolean;
  squareCustomerId: string | null;
  phone?: string | null;
  squareLoyaltyAccountId?: string | null;
  expiresAt?: Date | string | null;
};
type Membership = {
  status: string;
  source?: string | null;
  cancelledAt?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  plan: CustomerPlan | null;
};
export type KioskCustomerRejectReason =
  | "invalid_format"
  | "not_found"
  | "unverified"
  | "square_id_mismatch"
  | "expired"
  | "square_ref_unverified"
  | "no_entitlement";

export type KioskCustomerDependencies = {
  findTillReference(reference: string): Promise<{ customerId: number; squareCustomerId: string } | null>;
  getCustomer(customerId: number): Promise<CustomerRecord | null | undefined>;
  verifySquareReference(reference: string, squareCustomerId: string): Promise<boolean>;
  getMembership(customerId: number): Promise<Membership | null>;
  getGroupPlans(squareCustomerId: string): Promise<CustomerPlan[]>;
  getLoyalty(customer: CustomerRecord): Promise<{ accountId: string } | null>;
  onReject?(reason: KioskCustomerRejectReason): void;
};
export type KioskCustomer = {
  customerId: number;
  squareCustomerId: string;
  customerEmail: string;
  discountPercent: number;
  discountLabel?: string;
  excludeWithDeals: boolean;
  loyaltyAccountId: string | null;
};

/** Identity is independent of discount entitlement. Never enroll or provision a QR here. */
export async function resolveKioskCustomer(
  reference: unknown, deps: KioskCustomerDependencies, now = new Date(),
): Promise<KioskCustomer | null> {
  const reject = (reason: KioskCustomerRejectReason): null => {
    deps.onReject?.(reason);
    return null;
  };
  if (!validKioskMemberQr(reference)) return reject("invalid_format");
  const link = await deps.findTillReference(reference);
  if (!link || !/^[A-Za-z0-9_-]{8,64}$/.test(link.squareCustomerId)) return reject("not_found");
  const customer = await deps.getCustomer(link.customerId);
  const expiry = customer?.expiresAt ? new Date(customer.expiresAt) : null;
  if (!customer?.emailVerified || customer.id !== link.customerId) return reject("unverified");
  if (customer.squareCustomerId && customer.squareCustomerId !== link.squareCustomerId) {
    return reject("square_id_mismatch");
  }
  if (expiry && (!Number.isFinite(expiry.getTime()) || expiry <= now)) return reject("expired");
  if (!(await deps.verifySquareReference(reference, link.squareCustomerId))) return reject("square_ref_unverified");

  // No cached group subscription may grant a stale discount. A failed provider
  // check is unavailable, never a fabricated zero-discount/zero-points success.
  const [membership, groupPlans, loyalty] = await Promise.all([
    deps.getMembership(customer.id), deps.getGroupPlans(link.squareCustomerId), deps.getLoyalty(customer),
  ]);
  const periodEnd = membership?.currentPeriodEnd;
  const independentMembership = hasIndependentTillMembership(membership ? {
    ...membership,
    currentPeriodEnd: periodEnd instanceof Date ? periodEnd.toISOString() : periodEnd,
  } : null, now);
  const plan = independentMembership ? membership!.plan : groupPlans.find(plan => plan.active);
  if (!plan && !loyalty) return reject("no_entitlement");
  const discountPercent = Number(plan?.foodDrinkDiscount ?? 0);
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new Error("Invalid kiosk membership benefit");
  }
  return {
    customerId: customer.id, squareCustomerId: link.squareCustomerId, customerEmail: customer.email,
    discountPercent, ...(discountPercent > 0 ? { discountLabel: `${plan!.name} Member Discount` } : {}),
    excludeWithDeals: plan?.excludeWithDeals === true,
    loyaltyAccountId: loyalty?.accountId ?? null,
  };
}

export function registerKioskCustomerRoute(app: Express, deps: {
  resolve(reference: string): Promise<KioskCustomer | null>;
  rateLimited(request: Request): boolean;
  warn(): void;
}) {
  app.post("/api/orders/kiosk-customer", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (deps.rateLimited(req)) {
      res.status(429).json({ message: "Please wait before scanning again." }); return;
    }
    const parsed = CheckKioskCustomerBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "Scan a valid customer QR code." }); return;
    }
    try {
      const customer = await deps.resolve(parsed.data.reference);
      if (!customer) {
        res.status(404).json({ message: "We couldn’t verify an eligible customer QR. Please ask staff." }); return;
      }
      // A copied static QR must not reveal account details or usable customer IDs.
      res.json(CheckKioskCustomerResponse.parse({
        eligible: true, discountPercent: customer.discountPercent, loyaltyEligible: !!customer.loyaltyAccountId,
      }));
    } catch {
      deps.warn();
      res.status(503).json({ message: "Customer check-in is temporarily unavailable. Please try again or ask staff." });
    }
  });
}
