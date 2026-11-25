const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Rewards gates its shortcut by sign-in, focused screen and customer identity", () => {
  const source = read("app/(tabs)/rewards.tsx");
  assert.match(source, /isAuthenticated && isFocused && customer\?\.id != null/);
  assert.match(source, /key=\{`till-shortcut-\$\{customer\.id\}`\}/);
  assert.match(source, /return \(\) => setIsFocused\(false\)/);
  assert.ok(source.indexOf("<CustomerTillCodeShortcut") < source.indexOf("{!isAuthenticated ?"));
});

test("shortcut is scoped to the customer and requires server-confirmed eligibility", () => {
  const source = read("components/CustomerTillCodeShortcut.tsx");
  assert.match(source, /getGetCustomerTillCodeQueryKey\(\), customerId, "rewards-shortcut"/);
  assert.match(source, /gcTime: 0, staleTime: 0, retry: false, refetchOnWindowFocus: true/);
  assert.match(source, /query\.isLoading \|\| query\.isError \|\| query\.data\?\.eligible !== true/);
  assert.doesNotMatch(source, /console\.|AsyncStorage|localStorage|\.data\?\.reference/);
});

test("shortcut opens the existing Account QR without passing private identifiers", () => {
  const shortcut = read("components/CustomerTillCodeShortcut.tsx");
  assert.match(shortcut, /onPress=\{\(\) => router\.push\("\/account"\)\}/);
  assert.match(shortcut, /accessibilityLabel="Show my QR code"/);
  assert.match(read("app/account.tsx"), /<CustomerTillCode key=\{customer\.id\} customerId=\{customer\.id\}/);
  const card = read("components/CustomerTillCode.tsx");
  assert.match(card, /Platform\.OS === "ios"/);
  assert.match(card, /Save customer pass/);
});

test("Account cleanup cannot remove the Rewards shortcut query or a remounted observer", () => {
  const card = read("components/CustomerTillCode.tsx");
  assert.match(card, /cancelQueries\(\{ queryKey: key, exact: true \}\)/);
  assert.match(card, /if \(!query\?\.getObserversCount\(\)\) client\.removeQueries\(\{ queryKey: key, exact: true \}\)/);
});

test("QR card displays the signed-in name, not the raw till reference", () => {
  const card = read("components/CustomerTillCode.tsx");
  assert.match(read("app/account.tsx"), /customerName=\{customer\.name\}/);
  assert.match(card, /testID="customer-till-name"/);
  assert.doesNotMatch(card, /testID="till-reference"|>\{reference\}<\/Text>/);
  assert.match(card, /QRCode value=\{reference\}/);
  const shortcut = read("components/CustomerTillCodeShortcut.tsx");
  assert.doesNotMatch(shortcut, /backgroundColor: colors\.tint/);
  assert.match(shortcut, /minHeight: 48/);
});

test("verification and staff-review guidance are visible without exposing another account's code", () => {
  const card = read("components/CustomerTillCode.tsx");
  assert.match(card, /staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: true/);
  assert.match(card, /query\.data\?\.verificationRequired === true/);
  assert.match(card, /till-verification-required/);
  assert.match(card, /failure\?\.data\?\.error/);
  assert.match(card, /!query\.isError && !query\.isFetching/);
  assert.match(card, /mounted\.current = false/);
  assert.match(card, /activeRequest\.current !== token/);
});
