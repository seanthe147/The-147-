import { isNotNull } from "drizzle-orm";
import {
  customerSquareIdentities,
  customerTillOperations,
  customerTillReferences,
  customers,
  membershipSubscriptions,
} from "@workspace/db/schema";
import { db } from "@workspace/db";
import { inspectCustomerTillOperation } from "./customer-till-access";
import { TillCodeError } from "./customer-till-code-core";
import { storage } from "./storage";
import { findCustomerTillLocalConflicts } from "./customer-till-review-core";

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
};

const sentOrReserved = new Set(["reserved", "create_sent", "reference_sent"]);

function remoteIssue(error: unknown): CustomerTillReviewIssue {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (/more than one|multiple square|two or more square/.test(message)) return "duplicate_square_match";
  if (/merged|merge|removed/.test(message)) return "merged_identity";
  if (error instanceof TillCodeError && error.status === 409) return "identity_mismatch";
  return "square_unavailable";
}

async function checkRemoteStatus(accountId: number, phase: CustomerTillReviewCase["phase"]): Promise<CustomerTillReviewCase | null> {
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
    return { accountId, issue: remoteIssue(error), phase, relatedAccountIds: [] };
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
  for (const row of identities) if (row.phase === "create_sent") candidateIds.add(row.customerId);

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
      : "identity_create_sent";
    if (operation || identity?.phase === "create_sent") remoteIds.push({ id: accountId, phase });
  }

  // Bound concurrent Square reads so a large queue does not fan out requests.
  const remoteCases: CustomerTillReviewCase[] = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(4, remoteIds.length) }, async () => {
    while (cursor < remoteIds.length) {
      const item = remoteIds[cursor++];
      const result = await checkRemoteStatus(item.id, item.phase);
      if (result) remoteCases.push(result);
    }
  });
  await Promise.all(workers);

  const cases = [...conflicts.values(), ...remoteCases].sort((a, b) => a.accountId - b.accountId);
  const hasMore = orderedIds.length > pageIds.length;
  return {
    cases,
    hasMore,
    nextAfter: hasMore ? pageIds.at(-1) ?? after : null,
  };
}
