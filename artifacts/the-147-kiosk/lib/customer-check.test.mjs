import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCustomerCheckSequence, parseCustomerCheck } from "./customer-check.ts";

test("Rewards-only and zero-discount customers are valid check-ins", () => {
  assert.deepEqual(parseCustomerCheck({ eligible: true, discountPercent: 0, loyaltyEligible: true, customerId: "discard" }),
    { eligible: true, discountPercent: 0, loyaltyEligible: true });
  assert.deepEqual(parseCustomerCheck({ eligible: true, discountPercent: 10, loyaltyEligible: false }),
    { eligible: true, discountPercent: 10, loyaltyEligible: false });
});
test("missing or invalid eligibility/benefit data cannot silently link a customer", () => {
  for (const value of [null, {}, { eligible: false, discountPercent: 10, loyaltyEligible: true },
    { eligible: true, discountPercent: 10 }, { eligible: true, discountPercent: "10", loyaltyEligible: true },
    ...[-1, 101, NaN, Infinity].map(discountPercent => ({ eligible: true, discountPercent, loyaltyEligible: true }))]) {
    assert.equal(parseCustomerCheck(value), null);
  }
});
test("closing, removing or replacing a customer invalidates in-flight lookup results", () => {
  const requests = createCustomerCheckSequence();
  const first = requests.begin();
  assert.equal(requests.isPending(), true);
  requests.invalidate();
  assert.equal(requests.isCurrent(first), false);
  assert.equal(requests.finish(first), false);
  const second = requests.begin();
  assert.equal(requests.finish(first), false);
  assert.equal(requests.isPending(), true);
  assert.equal(requests.isCurrent(second), true);
  assert.equal(requests.finish(second), true);
  assert.equal(requests.isPending(), false);
});
test("a later scan wins over an earlier response", () => {
  const requests = createCustomerCheckSequence();
  const first = requests.begin(), second = requests.begin();
  assert.equal(requests.isCurrent(first), false);
  assert.equal(requests.finish(first), false);
  assert.equal(requests.isCurrent(second), true);
});
test("checkout keeps the trial transport guard and sends only the QR, never customer IDs", () => {
  const source = readFileSync(new URL("../components/KioskCheckoutSheet.tsx", import.meta.url), "utf8");
  assert.match(source, /kioskFetch\("POST", getCheckKioskCustomerUrl\(\), scan\)/);
  assert.match(source, /const scan: KioskCustomerScan = \{ reference \}/);
  assert.match(source, /customerChecks\.isPending\(\)/);
  assert.match(source, /!checkingMember && !scannerVisible/);
  assert.match(source, /memberReference \? \{ memberReference \}/);
  assert.doesNotMatch(source, /customerId\s*:/);
});
