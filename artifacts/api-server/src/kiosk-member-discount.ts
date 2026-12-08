import type { Express, Request } from "express";

export const validKioskMemberQr = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);

type MemberRecord = {
  customerId: number;
  squareCustomerId: string;
};
type MemberCustomer = {
  email: string;
  emailVerified: boolean;
  squareCustomerId: string | null;
  expiresAt?: Date | string | null;
};
type Membership = {
  status: string;
  cancelledAt?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  source?: string | null;
  plan: { name: string; active?: boolean; foodDrinkDiscount?: number | null; excludeWithDeals?: boolean } | null;
};
export type KioskMemberDiscount = {
  customerId: number;
  squareCustomerId: string;
  discountPercent: number;
  discountLabel: string;
  excludeWithDeals: boolean;
};

export async function resolveKioskMemberDiscount(
  reference: unknown,
  dependencies: {
    findTillReference: (reference: string) => Promise<MemberRecord | null>;
    getCustomer: (customerId: number) => Promise<MemberCustomer | null | undefined>;
    getMembership: (customerId: number) => Promise<Membership | null>;
    verifySquareReference: (reference: string, squareCustomerId: string) => Promise<boolean>;
    syncMembership: (customerId: number, email: string) => Promise<void>;
  },
  now = new Date(),
): Promise<KioskMemberDiscount | null> {
  if (!validKioskMemberQr(reference)) return null;
  const link = await dependencies.findTillReference(reference);
  if (!link || !/^[A-Za-z0-9_-]{8,64}$/.test(link.squareCustomerId)) return null;

  const customer = await dependencies.getCustomer(link.customerId);
  const customerExpiry = customer?.expiresAt ? new Date(customer.expiresAt) : null;
  if (!customer?.emailVerified || (customer.squareCustomerId && customer.squareCustomerId !== link.squareCustomerId) ||
      (customerExpiry && (!Number.isFinite(customerExpiry.getTime()) || customerExpiry <= now))) return null;

  // A copied or superseded QR must not be enough to claim this local link.
  if (!(await dependencies.verifySquareReference(reference, link.squareCustomerId))) return null;

  let membership = await dependencies.getMembership(link.customerId);
  if (!membership || membership.source === "square_group_sync") {
    await dependencies.syncMembership(link.customerId, customer.email);
    membership = await dependencies.getMembership(link.customerId);
  }
  if (!membership || membership.status !== "active" || membership.cancelledAt ||
      !membership.plan || membership.plan.active === false) return null;
  if (membership.currentPeriodEnd) {
    const periodEnd = new Date(membership.currentPeriodEnd);
    if (!Number.isFinite(periodEnd.getTime()) || periodEnd < now) return null;
  }
  const discountPercent = Number(membership.plan.foodDrinkDiscount);
  if (!Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent > 100) return null;
  return {
    customerId: link.customerId,
    squareCustomerId: link.squareCustomerId,
    discountPercent,
    discountLabel: `${membership.plan.name} Member Discount`,
    excludeWithDeals: membership.plan.excludeWithDeals === true,
  };
}

export function registerKioskMemberDiscountRoute(app: Express, dependencies: {
  resolve: (reference: unknown) => Promise<KioskMemberDiscount | null>;
  rateLimited: (request: Request) => boolean;
  warn: () => void;
}) {
  app.post("/api/orders/kiosk-member-discount", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (dependencies.rateLimited(req)) {
      res.status(429).json({ message: "Please wait before scanning again." }); return;
    }
    const reference = req.body?.reference;
    if (!validKioskMemberQr(reference)) {
      res.status(400).json({ message: "Scan a valid member QR code." }); return;
    }
    try {
      const member = await dependencies.resolve(reference);
      if (!member) {
        res.status(404).json({ message: "We couldn’t verify a member discount. Please ask staff for help." }); return;
      }
      // Never return the member's name, email, account id, plan, or Square id.
      res.json({ eligible: true, discountPercent: member.discountPercent });
    } catch {
      dependencies.warn();
      res.status(503).json({ message: "Member discounts are temporarily unavailable. Please ask staff." });
    }
  });
}
