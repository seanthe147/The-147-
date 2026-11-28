import type { SquareTillCustomer } from "../customer-till-code-core";
import { passMembershipType, type CustomerPassDetails } from "./pass-core";

type PassCustomer = { name: string; email: string; emailVerified: boolean; expiresAt: Date | null };
type Subscription = Parameters<typeof passMembershipType>[0];
type Invitation = { name: string; tier: string; squareCustomerGroupId: string | null };

export function unavailablePassCustomer(customer: PassCustomer | undefined, now = new Date()) {
  return !customer || !customer.emailVerified || !!(customer.expiresAt && customer.expiresAt <= now);
}
/** Pure display resolution: never controls prices, edits membership groups or authorizes payments. */
export function resolvePassDetails(customer: PassCustomer | undefined, reference: string,
  matches: SquareTillCustomer[], subscription: Subscription, invitations: Invitation[], now = new Date(),
  loyaltyPoints?: number | null): CustomerPassDetails {
  if (unavailablePassCustomer(customer, now)) {
    return { customerName: "Customer", membershipType: "Account unavailable", voided: true };
  }
  if (matches.length !== 1 || matches[0].reference_id !== reference ||
      matches[0].email_address?.trim().toLowerCase() !== customer!.email.trim().toLowerCase()) {
    return { customerName: customer!.name, membershipType: "Account needs review", voided: true };
  }
  let membershipType = passMembershipType(subscription, now);
  const invitationTier = (tier: string) => ["staff", "staff_internal"].includes(tier.toLowerCase()) ? "staff" : tier.toLowerCase();
  if (subscription?.plan && ["vip", "staff", "staff_internal"].includes(subscription.plan.tier.toLowerCase()) &&
      !invitations.some(plan => invitationTier(plan.tier) === invitationTier(subscription.plan!.tier) &&
        plan.squareCustomerGroupId && matches[0].group_ids?.includes(plan.squareCustomerGroupId))) {
    membershipType = "No active membership";
  }
  // A scheduled paid upgrade doesn't remove an existing invitation before it takes effect.
  // A held/cancelled/expired local subscription must never regain its label from stale Square groups.
  if (!subscription || ["pending", "pending_payment", "pending_start", "pending_upgrade"].includes(subscription.status)) {
    const invitation = invitations.find(plan => ["vip", "staff", "staff_internal", "platinum"].includes(plan.tier.toLowerCase()) &&
      plan.squareCustomerGroupId && matches[0].group_ids?.includes(plan.squareCustomerGroupId));
    if (invitation) membershipType = invitation.name;
  }
  return {
    customerName: customer!.name,
    membershipType,
    ...(loyaltyPoints !== undefined ? { loyaltyPoints } : {}),
  };
}
