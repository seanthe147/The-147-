export type CustomerTillReviewClaim = {
  customerId: number;
  squareCustomerId?: string | null;
  reference?: string | null;
};

export type CustomerTillLocalConflict = {
  issue: "duplicate_ownership" | "identity_mismatch";
  relatedAccountIds: number[];
};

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
