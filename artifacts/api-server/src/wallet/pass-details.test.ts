import test from "node:test";
import assert from "node:assert/strict";
import { resolvePassDetails } from "./pass-details";

const customer = {
  name: "Test Customer",
  email: "customer@example.test",
  emailVerified: true,
  expiresAt: null,
};
const reference = "147-test-reference";
const match = {
  id: "SQUARE-CUSTOMER",
  email_address: customer.email,
  reference_id: reference,
};

test("pass details include current loyalty points only for an exactly verified Square match", () => {
  const result = resolvePassDetails(customer, reference, [match], null, [], new Date(), 275);
  assert.equal(result.customerName, customer.name);
  assert.equal(result.loyaltyPoints, 275);
  assert.equal(result.membershipType, "No active membership");

  const mismatched = resolvePassDetails(customer, reference, [{
    ...match, email_address: "someone-else@example.test",
  }], null, [], new Date(), 275);
  assert.equal(mismatched.voided, true);
  assert.equal(mismatched.loyaltyPoints, undefined);
});

test("pass details preserve the difference between no linked loyalty account and lookup failure", () => {
  assert.equal(resolvePassDetails(customer, reference, [match], null, [], new Date(), null).loyaltyPoints, null);
  assert.equal(resolvePassDetails(customer, reference, [match], null, []).loyaltyPoints, undefined);
});

test("verified Platinum Square group is displayed when no local subscription exists", () => {
  const platinumGroup = "platinum-group";
  const result = resolvePassDetails(
    customer,
    reference,
    [{ ...match, group_ids: [platinumGroup] }],
    null,
    [{ name: "Platinum", tier: "platinum", squareCustomerGroupId: platinumGroup }],
  );
  assert.equal(result.membershipType, "Platinum");
});
