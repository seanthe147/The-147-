import { membershipBusinessDate, validDate } from "./membership-billing-policy";

export type CustomerTillEligibilityDecision = "eligible" | "denied" | "verification_required" | "unavailable";

export interface TillMembershipProof {
  source?: string | null;
  status: string;
  cancelledAt?: Date | string | null;
  currentPeriodEnd?: string | null;
  plan: { active: boolean } | null;
}

export function hasIndependentTillMembership(sub: TillMembershipProof | null, now = new Date()): boolean {
  // These rows are only a cached copy of group membership. The fresh Square
  // group check below is the authority, including after a group is removed.
  if (!sub || sub.source === "square_group_sync" || sub.status !== "active" ||
      sub.cancelledAt || sub.plan?.active !== true) return false;
  if (!sub.currentPeriodEnd) return true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(sub.currentPeriodEnd)) {
    return validDate(sub.currentPeriodEnd) && sub.currentPeriodEnd >= membershipBusinessDate(now);
  }
  const end = Date.parse(sub.currentPeriodEnd);
  return Number.isFinite(end) && end >= now.getTime();
}

/** Entitlement orchestration shared by all app QR and new Wallet access. */
export async function verifyCustomerTillEntitlements<S extends TillMembershipProof>(deps: {
  emailVerified: boolean;
  getSubscription: () => Promise<S | null>;
  checkSquareGroup: () => Promise<boolean>;
  checkLoyalty: () => Promise<boolean>;
  now?: Date;
}) {
  const [subscriptionResult, groupResult] = await Promise.allSettled([
    deps.getSubscription(), deps.checkSquareGroup(),
  ]);
  const subscription = subscriptionResult.status === "fulfilled" ? subscriptionResult.value : null;
  const activeMembership = hasIndependentTillMembership(subscription, deps.now);
  const squareGroupMember = groupResult.status === "fulfilled" && groupResult.value;
  let enrolledInLoyalty = false, loyaltyCheckFailed = false;
  if (!activeMembership && !squareGroupMember) {
    try { enrolledInLoyalty = await deps.checkLoyalty(); }
    catch { loyaltyCheckFailed = true; }
  }
  return {
    subscription, activeMembership, squareGroupMember,
    eligibility: decideCustomerTillEligibility({
      emailVerified: deps.emailVerified,
      activeMembership, squareMemberGroup: squareGroupMember,
      enrolledInActiveLoyaltyProgram: enrolledInLoyalty,
      lookupFailed: subscriptionResult.status === "rejected" ||
        groupResult.status === "rejected" || loyaltyCheckFailed,
    }),
  };
}

export function decideCustomerTillEligibility(input: {
  emailVerified: boolean;
  activeMembership: boolean;
  squareMemberGroup: boolean;
  enrolledInActiveLoyaltyProgram: boolean;
  lookupFailed: boolean;
}): CustomerTillEligibilityDecision {
  if (!input.emailVerified) return "verification_required";
  if (input.activeMembership || input.squareMemberGroup || input.enrolledInActiveLoyaltyProgram) return "eligible";
  return input.lookupFailed ? "unavailable" : "denied";
}
