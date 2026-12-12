import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  customerSquareIdentities,
  customerTillOperations,
  customerTillReferences,
  customers,
  membershipAuditLog,
  membershipSubscriptions,
} from "@workspace/db/schema";
import { db } from "@workspace/db";
import { inspectCustomerTillOperation } from "./customer-till-access";
import { TillCodeError } from "./customer-till-code-core";
import { storage } from "./storage";
import {
  diagnoseCustomerQrCase,
  findCustomerTillLocalConflicts,
  type CustomerQrAccountFacts,
  type CustomerQrSuggestedFix,
} from "./customer-till-review-core";

export type CustomerTillReviewIssue =
  | "duplicate_ownership"
  | "identity_mismatch"
  | "setup_not_sent"
  | "ambiguous_creation"
  | "ambiguous_reference"
  | "duplicate_square_match"
  | "merged_identity"
  | "square_unavailable"
  | "account_unavailable";

export type CustomerTillReviewCase = {
  accountId: number;
  issue: CustomerTillReviewIssue;
  phase: "reserved" | "create_sent" | "reference_sent" | "identity_create_sent" | "local_conflict";
  relatedAccountIds: number[];
  reason?: string;
  accountSummary?: CustomerQrAccountFacts;
  relatedAccounts?: CustomerQrAccountFacts[];
  suggestedFix?: CustomerQrSuggestedFix;
};

export type CustomerTillAccountStatus = {
  state: "active" | "needs_review" | "unverified" | "not_set_up";
  headline: string;
  reason: string;
  issue?: CustomerTillReviewIssue;
  relatedAccountIds: number[];
  accountSummary: CustomerQrAccountFacts;
  relatedAccounts: CustomerQrAccountFacts[];
  suggestedFix?: CustomerQrSuggestedFix;
  canRecheck: boolean;
  canOwnerResolve: boolean;
};

const sentOrReserved = new Set(["reserved", "create_sent", "reference_sent"]);
const activeSubStatuses = new Set(["active", "past_due", "pending"]);

function sanitizeRemoteError(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  const msg = error.message.trim();
  if (!msg) return null;
  // Never echo raw Square IDs, QR tokens, or email addresses back in review strings.
  return msg
    .replace(/[A-Z0-9]{16,}/g, "[id]")
    .replace(/\S+@\S+\.\S+/g, "[email]")
    .slice(0, 180);
}

function remoteIssue(error: unknown): CustomerTillReviewIssue {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (/more than one|multiple square|two or more square/.test(message)) return "duplicate_square_match";
  if (/merged|merge|removed/.test(message)) return "merged_identity";
  if (error instanceof TillCodeError && error.status === 409) return "identity_mismatch";
  return "square_unavailable";
}

async function loadAccountFactsMap(accountIds: number[]): Promise<Map<number, CustomerQrAccountFacts>> {
  const uniqueIds = [...new Set(accountIds.filter(id => Number.isSafeInteger(id) && id > 0))];
  const map = new Map<number, CustomerQrAccountFacts>();
  if (!uniqueIds.length) return map;
  const [custRows, opRows, refRows, identRows, subRows] = await Promise.all([
    db.select({
      id: customers.id,
      emailVerified: customers.emailVerified,
      squareCustomerId: customers.squareCustomerId,
    }).from(customers).where(inArray(customers.id, uniqueIds)),
    db.select({ customerId: customerTillOperations.customerId, phase: customerTillOperations.phase })
      .from(customerTillOperations).where(inArray(customerTillOperations.customerId, uniqueIds)),
    db.select({ customerId: customerTillReferences.customerId })
      .from(customerTillReferences).where(inArray(customerTillReferences.customerId, uniqueIds)),
    db.select({ customerId: customerSquareIdentities.customerId, phase: customerSquareIdentities.phase })
      .from(customerSquareIdentities).where(inArray(customerSquareIdentities.customerId, uniqueIds)),
    db.select({ customerId: membershipSubscriptions.customerId, status: membershipSubscriptions.status })
      .from(membershipSubscriptions).where(inArray(membershipSubscriptions.customerId, uniqueIds)),
  ]);
  const opByCust = new Map(opRows.map(r => [r.customerId, r.phase]));
  const refSet = new Set(refRows.map(r => r.customerId));
  const identByCust = new Map(identRows.map(r => [r.customerId, r.phase]));
  const activeSubSet = new Set(
    subRows.filter(r => r.customerId && activeSubStatuses.has(String(r.status || "").toLowerCase())).map(r => r.customerId!),
  );
  for (const id of uniqueIds) {
    const c = custRows.find(r => r.id === id);
    map.set(id, {
      accountId: id,
      emailVerified: !!c?.emailVerified,
      hasActiveMembership: activeSubSet.has(id),
      hasQrReference: refSet.has(id),
      hasSquareLink: !!c?.squareCustomerId,
      opPhase: opByCust.get(id) ?? null,
      identityPhase: identByCust.get(id) ?? null,
    });
  }
  return map;
}

async function checkRemoteStatus(
  accountId: number,
  phase: CustomerTillReviewCase["phase"],
): Promise<(CustomerTillReviewCase & { _remoteDetail?: string | null }) | null> {
  const customer = await storage.getCustomerById(accountId);
  if (!customer) return { accountId, issue: "account_unavailable", phase, relatedAccountIds: [] };

  try {
    // `provision: false` is strictly read-only: it may inspect Square, but
    // must never claim a sent phase, create a customer, or write a reference.
    const result = await inspectCustomerTillOperation(customer);
    if (result.reference) return null;
    const issue = phase === "reserved"
      ? "setup_not_sent"
      : phase === "create_sent" || phase === "identity_create_sent"
        ? "ambiguous_creation"
        : "ambiguous_reference";
    return { accountId, issue, phase, relatedAccountIds: [] };
  } catch (error) {
    return {
      accountId,
      issue: remoteIssue(error),
      phase,
      relatedAccountIds: [],
      _remoteDetail: sanitizeRemoteError(error),
    };
  }
}

export async function listCustomerTillReviewCases(options: { after?: number; limit?: number } = {}) {
  const after = Number.isSafeInteger(options.after) && (options.after ?? 0) > 0 ? options.after! : 0;
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
  const [operations, references, identities, customerLinks, membershipLinks] = await Promise.all([
    db.select().from(customerTillOperations),
    db.select().from(customerTillReferences),
    db.select().from(customerSquareIdentities),
    db.select({ customerId: customers.id, squareCustomerId: customers.squareCustomerId })
      .from(customers).where(isNotNull(customers.squareCustomerId)),
    db.select({ customerId: membershipSubscriptions.customerId, squareCustomerId: membershipSubscriptions.squareCustomerId })
      .from(membershipSubscriptions).where(isNotNull(membershipSubscriptions.squareCustomerId)),
  ]);

  const localConflicts = findCustomerTillLocalConflicts([
    operations,
    references,
    identities.map(row => ({
      customerId: row.customerId,
      squareCustomerId: row.squareCustomerId,
      reference: row.creationReference,
    })),
    customerLinks,
    membershipLinks,
  ]);
  const operationByCustomer = new Map(operations.map(row => [row.customerId, row]));
  const identityByCustomer = new Map(identities.map(row => [row.customerId, row]));
  const candidateIds = new Set(localConflicts.keys());
  for (const row of operations) if (sentOrReserved.has(row.phase)) candidateIds.add(row.customerId);
  for (const row of identities) if (row.phase === "create_sent" || row.phase === "reserved") candidateIds.add(row.customerId);

  const orderedIds = [...candidateIds].filter(id => id > after).sort((a, b) => a - b);
  const pageIds = orderedIds.slice(0, limit);
  const conflicts = new Map<number, CustomerTillReviewCase>();
  const remoteIds: Array<{ id: number; phase: CustomerTillReviewCase["phase"] }> = [];
  for (const accountId of pageIds) {
    const conflict = localConflicts.get(accountId);
    if (conflict) {
      conflicts.set(accountId, {
        accountId,
        issue: conflict.issue,
        phase: "local_conflict",
        relatedAccountIds: conflict.relatedAccountIds,
      });
      continue;
    }
    const operation = operationByCustomer.get(accountId);
    const identity = identityByCustomer.get(accountId);
    const phase = operation && sentOrReserved.has(operation.phase)
      ? operation.phase as CustomerTillReviewCase["phase"]
      : identity?.phase === "reserved"
        ? "reserved"
        : "identity_create_sent";
    if (operation || identity?.phase === "create_sent" || identity?.phase === "reserved") {
      remoteIds.push({ id: accountId, phase });
    }
  }

  // Bound concurrent Square reads so a large queue does not fan out requests.
  const remoteCases: Array<CustomerTillReviewCase & { _remoteDetail?: string | null }> = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, remoteIds.length) }, async () => {
    while (cursor < remoteIds.length) {
      const item = remoteIds[cursor++];
      const result = await checkRemoteStatus(item.id, item.phase);
      if (result) remoteCases.push(result);
    }
  });
  await Promise.all(workers);

  const rawCases = [...conflicts.values(), ...remoteCases].sort((a, b) => a.accountId - b.accountId);
  const allIds = rawCases.flatMap(c => [c.accountId, ...c.relatedAccountIds]);
  const factsMap = await loadAccountFactsMap(allIds);

  const cases: CustomerTillReviewCase[] = rawCases.map(c => {
    const accountSummary = factsMap.get(c.accountId) ?? {
      accountId: c.accountId,
      emailVerified: false,
      hasActiveMembership: false,
      hasQrReference: false,
      hasSquareLink: false,
      opPhase: null,
      identityPhase: null,
    };
    const relatedAccounts = c.relatedAccountIds
      .map(id => factsMap.get(id))
      .filter((x): x is CustomerQrAccountFacts => !!x);
    const remoteDetail = "_remoteDetail" in c ? (c as { _remoteDetail?: string | null })._remoteDetail : null;
    const diagnosis = diagnoseCustomerQrCase(c.issue, accountSummary, relatedAccounts, remoteDetail);
    return {
      accountId: c.accountId,
      issue: c.issue,
      phase: c.phase,
      relatedAccountIds: c.relatedAccountIds,
      reason: diagnosis.reason,
      accountSummary,
      relatedAccounts,
      suggestedFix: diagnosis.suggestedFix,
    };
  });

  const hasMore = orderedIds.length > pageIds.length;
  return {
    cases,
    hasMore,
    nextAfter: hasMore ? pageIds.at(-1) ?? after : null,
  };
}

/**
 * Single-account QR diagnostic summary for the Customer Accounts screen so
 * clicking "Open account #..." immediately shows the QR status, exact reason,
 * and safe fix actions.
 */
export async function getCustomerTillAccountStatus(
  accountId: number,
  role: string,
): Promise<CustomerTillAccountStatus> {
  const canRecheck = role === "manager" || role === "owner";
  const canOwnerResolve = role === "owner";
  const [operations, references, identities, customerLinks, membershipLinks] = await Promise.all([
    db.select().from(customerTillOperations),
    db.select().from(customerTillReferences),
    db.select().from(customerSquareIdentities),
    db.select({ customerId: customers.id, squareCustomerId: customers.squareCustomerId })
      .from(customers).where(isNotNull(customers.squareCustomerId)),
    db.select({ customerId: membershipSubscriptions.customerId, squareCustomerId: membershipSubscriptions.squareCustomerId })
      .from(membershipSubscriptions).where(isNotNull(membershipSubscriptions.squareCustomerId)),
  ]);

  const localConflicts = findCustomerTillLocalConflicts([
    operations,
    references,
    identities.map(row => ({
      customerId: row.customerId,
      squareCustomerId: row.squareCustomerId,
      reference: row.creationReference,
    })),
    customerLinks,
    membershipLinks,
  ]);

  const conflict = localConflicts.get(accountId);
  const relatedIds = conflict?.relatedAccountIds ?? [];
  const factsMap = await loadAccountFactsMap([accountId, ...relatedIds]);
  const accountSummary = factsMap.get(accountId) ?? {
    accountId,
    emailVerified: false,
    hasActiveMembership: false,
    hasQrReference: false,
    hasSquareLink: false,
    opPhase: null,
    identityPhase: null,
  };
  const relatedAccounts = relatedIds
    .map(id => factsMap.get(id))
    .filter((x): x is CustomerQrAccountFacts => !!x);

  if (conflict) {
    const diagnosis = diagnoseCustomerQrCase(conflict.issue, accountSummary, relatedAccounts);
    return {
      state: "needs_review",
      headline: conflict.issue === "duplicate_ownership" ? "Duplicate Square link detected" : "Customer identity links disagree",
      reason: diagnosis.reason,
      issue: conflict.issue,
      relatedAccountIds: relatedIds,
      accountSummary,
      relatedAccounts,
      suggestedFix: diagnosis.suggestedFix,
      canRecheck,
      canOwnerResolve,
    };
  }

  const op = operations.find(r => r.customerId === accountId);
  const ident = identities.find(r => r.customerId === accountId);
  if ((op && sentOrReserved.has(op.phase)) || ident?.phase === "create_sent" || ident?.phase === "reserved") {
    const phase = (op && sentOrReserved.has(op.phase)
      ? op.phase
      : ident?.phase === "reserved"
        ? "reserved"
        : "identity_create_sent") as CustomerTillReviewCase["phase"];
    const remote = await checkRemoteStatus(accountId, phase);
    if (remote) {
      const diagnosis = diagnoseCustomerQrCase(remote.issue, accountSummary, [], remote._remoteDetail);
      return {
        state: "needs_review",
        headline: "QR setup needs attention",
        reason: diagnosis.reason,
        issue: remote.issue,
        relatedAccountIds: [],
        accountSummary,
        relatedAccounts: [],
        suggestedFix: diagnosis.suggestedFix,
        canRecheck,
        canOwnerResolve,
      };
    }
  }

  if (accountSummary.hasQrReference) {
    return {
      state: "active",
      headline: "Customer QR code is active",
      reason: "This account has a confirmed Square profile link and an active till QR code.",
      relatedAccountIds: [],
      accountSummary,
      relatedAccounts: [],
      canRecheck,
      canOwnerResolve,
    };
  }

  if (!accountSummary.emailVerified) {
    return {
      state: "unverified",
      headline: "Email not verified yet",
      reason: "The customer must verify their email address before they can set up a till QR code.",
      relatedAccountIds: [],
      accountSummary,
      relatedAccounts: [],
      canRecheck,
      canOwnerResolve,
    };
  }

  return {
    state: "not_set_up",
    headline: "QR code not set up yet",
    reason: accountSummary.hasActiveMembership
      ? "This account has a verified email and active membership. The customer can tap Set up my QR code in the app."
      : "No QR code is set up yet. Customer QR access is available once they have an active membership or enroll in The 147 Rewards.",
    relatedAccountIds: [],
    accountSummary,
    relatedAccounts: [],
    canRecheck,
    canOwnerResolve,
  };
}

/**
 * Read-only re-verification against Square for a single account. Never creates
 * a Square profile or overwrites a QR reference.
 */
export async function recheckCustomerTillCase(accountId: number, role: string) {
  const status = await getCustomerTillAccountStatus(accountId, role);
  return {
    ok: true,
    resolved: status.state !== "needs_review",
    message: status.state === "active"
      ? "Verified with Square: QR code is active and healthy."
      : status.state === "needs_review"
        ? `Still needs review: ${status.reason}`
        : status.reason,
    qrStatus: status,
  };
}

/**
 * Owner-only safe fix for confirmed duplicate_ownership conflicts.
 * Refuses to unlink any account that holds an active membership or active QR
 * reference, and requires at least one other account sharing the Square link.
 */
export async function unlinkDuplicateCustomerSquareLink(
  accountId: number,
  staffUsername: string,
  reason: string,
) {
  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length > 500) {
    throw new TillCodeError(400, "Enter a short reason for unlinking this duplicate Square link.");
  }

  return db.transaction(async tx => {
    const [target] = await tx.select().from(customers).where(eq(customers.id, accountId)).for("update");
    if (!target) throw new TillCodeError(404, "Customer account not found.");
    if (!target.squareCustomerId) {
      throw new TillCodeError(409, "This account does not have a Square link to remove.");
    }

    const [activeSubs, refs, sharedCustomers] = await Promise.all([
      tx.select({ id: membershipSubscriptions.id, status: membershipSubscriptions.status })
        .from(membershipSubscriptions)
        .where(eq(membershipSubscriptions.customerId, accountId)),
      tx.select({ customerId: customerTillReferences.customerId })
        .from(customerTillReferences)
        .where(eq(customerTillReferences.customerId, accountId)),
      tx.select({ id: customers.id })
        .from(customers)
        .where(eq(customers.squareCustomerId, target.squareCustomerId)),
    ]);

    if (activeSubs.some(s => activeSubStatuses.has(String(s.status || "").toLowerCase()))) {
      throw new TillCodeError(409, "Cannot unlink an account with an active membership. Unlink the inactive duplicate account instead.");
    }
    if (refs.length > 0) {
      throw new TillCodeError(409, "Cannot unlink an account that owns an active QR code. Unlink the duplicate account without a QR code instead.");
    }
    const otherOwners = sharedCustomers.filter(c => c.id !== accountId);
    if (otherOwners.length === 0) {
      throw new TillCodeError(409, "No duplicate account shares this Square link anymore. Refresh to check the latest status.");
    }

    await tx.update(customers).set({ squareCustomerId: null }).where(eq(customers.id, accountId));
    await tx.delete(customerTillOperations).where(eq(customerTillOperations.customerId, accountId));
    await tx.delete(customerSquareIdentities).where(eq(customerSquareIdentities.customerId, accountId));
    await tx.insert(membershipAuditLog).values({
      customerId: accountId,
      action: "customer_qr_duplicate_unlinked",
      staffUsername,
      note: `Unlinked duplicate Square profile (kept on account(s) ${otherOwners.map(o => `#${o.id}`).join(", ")}); ${cleanReason}`,
    });

    return {
      ok: true,
      unlinkedAccountId: accountId,
      keptAccountIds: otherOwners.map(o => o.id),
      message: `Removed the duplicate Square link from Account #${accountId}. Account(s) ${otherOwners.map(o => `#${o.id}`).join(", ")} kept their Square profile and QR code untouched.`,
    };
  });
}

/**
 * Owner-only safe fix for stalled `reserved` (never-sent) QR setup rows.
 * Never clears `create_sent` or `reference_sent` markers.
 */
export async function resetStalledCustomerQrReservation(
  accountId: number,
  staffUsername: string,
  reason: string,
) {
  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length > 500) {
    throw new TillCodeError(400, "Enter a short reason for clearing this stalled reservation.");
  }

  return db.transaction(async tx => {
    const [op] = await tx.select().from(customerTillOperations).where(eq(customerTillOperations.customerId, accountId));
    const [ident] = await tx.select().from(customerSquareIdentities).where(eq(customerSquareIdentities.customerId, accountId));

    if (op && op.phase !== "reserved") {
      throw new TillCodeError(409, "This QR setup was already sent to Square and cannot be reset automatically. Use Re-verify with Square instead.");
    }
    if (ident && ident.phase !== "reserved" && ident.phase !== "linked") {
      throw new TillCodeError(409, "This Square profile creation was already sent to Square and cannot be reset automatically. Use Re-verify with Square instead.");
    }

    let cleared = 0;
    if (op && op.phase === "reserved") {
      await tx.delete(customerTillOperations).where(and(
        eq(customerTillOperations.customerId, accountId),
        eq(customerTillOperations.phase, "reserved"),
      ));
      cleared++;
    }
    if (ident && ident.phase === "reserved") {
      await tx.delete(customerSquareIdentities).where(and(
        eq(customerSquareIdentities.customerId, accountId),
        eq(customerSquareIdentities.phase, "reserved"),
      ));
      cleared++;
    }
    if (cleared === 0) {
      throw new TillCodeError(409, "No unsent reservation found to clear on this account.");
    }

    await tx.insert(membershipAuditLog).values({
      customerId: accountId,
      action: "customer_qr_reservation_reset",
      staffUsername,
      note: `Cleared unsent QR reservation (${cleared} row); ${cleanReason}`,
    });

    return {
      ok: true,
      accountId,
      message: `Cleared the unsent QR reservation for Account #${accountId}. The customer can now tap Set up my QR code in the app.`,
    };
  });
}
