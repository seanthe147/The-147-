import test from "node:test";
import assert from "node:assert/strict";
import { findCustomerTillLocalConflicts } from "./customer-till-review-core";

test("local QR ownership conflicts expose only local account numbers", () => {
  const conflicts = findCustomerTillLocalConflicts([
    [{ customerId: 10, squareCustomerId: "PRIVATE-SQUARE-ID", reference: "PRIVATE-REFERENCE" }],
    [{ customerId: 11, squareCustomerId: "PRIVATE-SQUARE-ID", reference: "OTHER-REFERENCE" }],
  ]);
  assert.deepEqual(conflicts.get(10), { issue: "duplicate_ownership", relatedAccountIds: [11] });
  assert.deepEqual(conflicts.get(11), { issue: "duplicate_ownership", relatedAccountIds: [10] });
  assert.equal(JSON.stringify([...conflicts.values()]).includes("PRIVATE"), false);
});

test("a single account with conflicting linked identities is flagged without identifiers", () => {
  const conflicts = findCustomerTillLocalConflicts([
    [{ customerId: 20, squareCustomerId: "SQUARE-ONE", reference: "REFERENCE-ONE" }],
    [{ customerId: 20, squareCustomerId: "SQUARE-TWO", reference: "REFERENCE-TWO" }],
  ]);
  assert.deepEqual(conflicts.get(20), { issue: "identity_mismatch", relatedAccountIds: [] });
  assert.equal(JSON.stringify([...conflicts.values()]).includes("SQUARE"), false);
});

test("consistent duplicate representations of one owner are not a conflict", () => {
  const conflicts = findCustomerTillLocalConflicts([
    [{ customerId: 30, squareCustomerId: "SAME-ID", reference: "SAME-REFERENCE" }],
    [{ customerId: 30, squareCustomerId: "SAME-ID", reference: "SAME-REFERENCE" }],
  ]);
  assert.equal(conflicts.size, 0);
});
