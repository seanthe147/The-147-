import test from "node:test";
import assert from "node:assert/strict";
import { diagnoseCustomerQrCase, findCustomerTillLocalConflicts } from "./customer-till-review-core";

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

test("diagnoseCustomerQrCase recommends unlinking only the inactive duplicate account", () => {
  const inactiveDup = {
    accountId: 20, emailVerified: false, hasActiveMembership: false,
    hasQrReference: false, hasSquareLink: true, opPhase: null, identityPhase: null,
  };
  const activeMember = {
    accountId: 21, emailVerified: true, hasActiveMembership: true,
    hasQrReference: true, hasSquareLink: true, opPhase: null, identityPhase: null,
  };

  const fromDup = diagnoseCustomerQrCase("duplicate_ownership", inactiveDup, [activeMember]);
  assert.equal(fromDup.suggestedFix.action, "unlink_duplicate");
  assert.equal(fromDup.suggestedFix.safeToApply, true);
  assert.equal(fromDup.suggestedFix.targetAccountId, 20);
  assert.match(fromDup.reason, /Account #20.*Account #21/);

  const fromMember = diagnoseCustomerQrCase("duplicate_ownership", activeMember, [inactiveDup]);
  assert.equal(fromMember.suggestedFix.action, "unlink_duplicate");
  assert.equal(fromMember.suggestedFix.safeToApply, true);
  assert.equal(fromMember.suggestedFix.targetAccountId, 20);
});

test("diagnoseCustomerQrCase refuses automatic unlink when both accounts hold active data", () => {
  const a = {
    accountId: 40, emailVerified: true, hasActiveMembership: true,
    hasQrReference: true, hasSquareLink: true, opPhase: null, identityPhase: null,
  };
  const b = {
    accountId: 41, emailVerified: true, hasActiveMembership: true,
    hasQrReference: false, hasSquareLink: true, opPhase: null, identityPhase: null,
  };
  const diag = diagnoseCustomerQrCase("duplicate_ownership", a, [b]);
  assert.equal(diag.suggestedFix.action, "manual");
  assert.equal(diag.suggestedFix.safeToApply, false);
});

test("diagnoseCustomerQrCase offers reset_reservation for unsent setup and recheck for ambiguous reference", () => {
  const reserved = {
    accountId: 13, emailVerified: true, hasActiveMembership: true,
    hasQrReference: false, hasSquareLink: true, opPhase: null, identityPhase: "reserved",
  };
  const d1 = diagnoseCustomerQrCase("setup_not_sent", reserved, []);
  assert.equal(d1.suggestedFix.action, "reset_reservation");
  assert.equal(d1.suggestedFix.safeToApply, true);

  const d2 = diagnoseCustomerQrCase("ambiguous_reference", reserved, [], "Timed out");
  assert.equal(d2.suggestedFix.action, "recheck");
  assert.equal(d2.suggestedFix.safeToApply, true);
  assert.match(d2.reason, /Timed out/);
});
