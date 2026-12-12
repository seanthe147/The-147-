export type CustomerTillReviewClaim = {
  customerId: number;
  squareCustomerId?: string | null;
  reference?: string | null;
};

export type CustomerTillLocalConflict = {
  issue: "duplicate_ownership" | "identity_mismatch";
  relatedAccountIds: number[];
};

export type CustomerQrAccountFacts = {
  accountId: number;
  emailVerified: boolean;
  hasActiveMembership: boolean;
  hasQrReference: boolean;
  hasSquareLink: boolean;
  opPhase: string | null;
  identityPhase: string | null;
};

export type CustomerQrSuggestedFix = {
  action: "recheck" | "unlink_duplicate" | "reset_reservation" | "manual";
  label: string;
  description: string;
  safeToApply: boolean;
  targetAccountId?: number;
};

function describeAccountFacts(a: CustomerQrAccountFacts): string {
  const parts: string[] = [
    a.emailVerified ? "email verified" : "email unverified",
    a.hasActiveMembership ? "active membership" : "no active membership",
    a.hasQrReference ? "QR active" : "no QR",
  ];
  return `Account #${a.accountId} (${parts.join(", ")})`;
}

/**
 * Produces a specific, plain-English reason and a safe suggested fix for a
 * customer QR review case without exposing PII, raw Square IDs, or QR tokens.
 */
export function diagnoseCustomerQrCase(
  issue:
    | "duplicate_ownership"
    | "identity_mismatch"
    | "setup_not_sent"
    | "ambiguous_creation"
    | "ambiguous_reference"
    | "duplicate_square_match"
    | "merged_identity"
    | "square_unavailable"
    | "account_unavailable",
  account: CustomerQrAccountFacts,
  relatedAccounts: CustomerQrAccountFacts[] = [],
  remoteDetail?: string | null,
): { reason: string; suggestedFix: CustomerQrSuggestedFix } {
  if (issue === "duplicate_ownership") {
    const others = relatedAccounts.filter(r => r.accountId !== account.accountId);
    const otherDesc = others.length
      ? others.map(describeAccountFacts).join("; ")
      : "another customer account";
    const reason = `${describeAccountFacts(account)} shares the same Square customer link as ${otherDesc}.`;

    const allGroup = [account, ...others];
    const isSafeDuplicate = (a: CustomerQrAccountFacts) =>
      !a.hasActiveMembership && !a.hasQrReference;
    const isStrongKeeper = (a: CustomerQrAccountFacts) =>
      a.hasQrReference || a.hasActiveMembership || a.emailVerified;

    const keepers = allGroup.filter(a => !isSafeDuplicate(a) || isStrongKeeper(a));
    if (isSafeDuplicate(account) && others.some(o => isStrongKeeper(o))) {
      const keeper = others.find(o => o.hasQrReference || o.hasActiveMembership) ?? others[0];
      return {
        reason,
        suggestedFix: {
          action: "unlink_duplicate",
          targetAccountId: account.accountId,
          safeToApply: true,
          label: `Unlink duplicate Square link from Account #${account.accountId}`,
          description: `Removes the duplicate Square link from Account #${account.accountId} (no active membership, no QR) so Account #${keeper.accountId} keeps its Square profile and QR code untouched.`,
        },
      };
    }
    const safeOther = others.find(o => isSafeDuplicate(o) && keepers.some(k => k.accountId !== o.accountId));
    if (safeOther) {
      return {
        reason,
        suggestedFix: {
          action: "unlink_duplicate",
          targetAccountId: safeOther.accountId,
          safeToApply: true,
          label: `Unlink duplicate Square link from Account #${safeOther.accountId}`,
          description: `Removes the duplicate Square link from Account #${safeOther.accountId} (no active membership, no QR) so Account #${account.accountId} keeps its Square profile and QR code untouched.`,
        },
      };
    }
    return {
      reason,
      suggestedFix: {
        action: "manual",
        safeToApply: false,
        label: "Manual review required",
        description: "More than one linked account has an active membership or QR code. Confirm ownership with the customer before changing either link in Square.",
      },
    };
  }

  if (issue === "setup_not_sent") {
    return {
      reason: `${describeAccountFacts(account)} reserved QR setup locally, but no request was ever sent to Square.`,
      suggestedFix: {
        action: "reset_reservation",
        targetAccountId: account.accountId,
        safeToApply: true,
        label: "Clear stalled reservation",
        description: "Clears the unsent local reservation so the customer can tap Set up my QR code cleanly in the app.",
      },
    };
  }

  if (issue === "ambiguous_creation") {
    return {
      reason: `${describeAccountFacts(account)} sent a profile creation request to Square that did not return confirmation.${remoteDetail ? ` (${remoteDetail})` : ""}`,
      suggestedFix: {
        action: "recheck",
        targetAccountId: account.accountId,
        safeToApply: true,
        label: "Re-verify with Square",
        description: "Runs a read-only check against Square. If Square already created the profile and QR reference, the error clears automatically.",
      },
    };
  }

  if (issue === "ambiguous_reference") {
    return {
      reason: `${describeAccountFacts(account)} sent a QR reference update to Square that has not been confirmed back yet.${remoteDetail ? ` (${remoteDetail})` : ""}`,
      suggestedFix: {
        action: "recheck",
        targetAccountId: account.accountId,
        safeToApply: true,
        label: "Re-verify with Square",
        description: "Checks Square read-only to see whether the QR reference is already live on the customer profile.",
      },
    };
  }

  if (issue === "duplicate_square_match") {
    return {
      reason: `More than one Square customer profile matches ${describeAccountFacts(account)}'s verified email, so the app refused to guess which profile to link.`,
      suggestedFix: {
        action: "manual",
        safeToApply: false,
        label: "Merge duplicate profiles in Square",
        description: "Open Square Dashboard → Customers, search this customer's email, merge the duplicate profiles into one, then click Re-verify with Square.",
      },
    };
  }

  if (issue === "merged_identity") {
    return {
      reason: `The Square customer profile previously linked to ${describeAccountFacts(account)} was merged or removed in Square.`,
      suggestedFix: {
        action: "manual",
        safeToApply: false,
        label: "Check Square merge history",
        description: "Confirm the surviving customer profile in Square Dashboard with the customer before updating any link.",
      },
    };
  }

  if (issue === "identity_mismatch") {
    return {
      reason: `${describeAccountFacts(account)} has conflicting Square profile links across its account, membership, or QR records.${remoteDetail ? ` (${remoteDetail})` : ""}`,
      suggestedFix: {
        action: "recheck",
        targetAccountId: account.accountId,
        safeToApply: true,
        label: "Re-verify with Square",
        description: "Checks Square read-only to confirm which profile is active. If the conflict persists, verify the customer's profile in Square Dashboard.",
      },
    };
  }

  if (issue === "account_unavailable") {
    return {
      reason: `Account #${account.accountId} could not be loaded during the QR check.`,
      suggestedFix: {
        action: "manual",
        safeToApply: false,
        label: "Check account status",
        description: "Confirm whether the account still exists in Customer Accounts.",
      },
    };
  }

  return {
    reason: `Square could not be reached to verify ${describeAccountFacts(account)}.${remoteDetail ? ` (${remoteDetail})` : ""}`,
    suggestedFix: {
      action: "recheck",
      targetAccountId: account.accountId,
      safeToApply: true,
      label: "Re-verify with Square",
      description: "Retry the read-only Square check once Square is responding.",
    },
  };
}

/** Compares identifiers privately; returned data contains account numbers only. */
export function findCustomerTillLocalConflicts(claimGroups: CustomerTillReviewClaim[][]) {
  const claims = claimGroups.flat();
  const squareOwners = new Map<string, Set<number>>();
  const referenceOwners = new Map<string, Set<number>>();
  const squareIdsByCustomer = new Map<number, Set<string>>();
  const referencesByCustomer = new Map<number, Set<string>>();

  const add = (map: Map<string, Set<number>>, key: string | null | undefined, customerId: number) => {
    if (!key) return;
    const owners = map.get(key) ?? new Set<number>();
    owners.add(customerId);
    map.set(key, owners);
  };

  for (const claim of claims) {
    if (claim.squareCustomerId) {
      add(squareOwners, claim.squareCustomerId, claim.customerId);
      const ids = squareIdsByCustomer.get(claim.customerId) ?? new Set<string>();
      ids.add(claim.squareCustomerId);
      squareIdsByCustomer.set(claim.customerId, ids);
    }
    if (claim.reference) {
      add(referenceOwners, claim.reference, claim.customerId);
      const refs = referencesByCustomer.get(claim.customerId) ?? new Set<string>();
      refs.add(claim.reference);
      referencesByCustomer.set(claim.customerId, refs);
    }
  }

  const sharedOwners = new Map<number, Set<number>>();
  for (const owners of [...squareOwners.values(), ...referenceOwners.values()]) {
    if (owners.size < 2) continue;
    for (const id of owners) {
      const related = sharedOwners.get(id) ?? new Set<number>();
      for (const other of owners) if (other !== id) related.add(other);
      sharedOwners.set(id, related);
    }
  }

  const ids = new Set([...squareIdsByCustomer.keys(), ...referencesByCustomer.keys()]);
  const conflicts = new Map<number, CustomerTillLocalConflict>();
  for (const customerId of ids) {
    const relatedAccountIds = [...(sharedOwners.get(customerId) ?? [])].sort((a, b) => a - b);
    const issue = relatedAccountIds.length
      ? "duplicate_ownership"
      : (squareIdsByCustomer.get(customerId)?.size ?? 0) > 1 ||
        (referencesByCustomer.get(customerId)?.size ?? 0) > 1
        ? "identity_mismatch"
        : null;
    if (issue) conflicts.set(customerId, { issue, relatedAccountIds });
  }
  return conflicts;
}
