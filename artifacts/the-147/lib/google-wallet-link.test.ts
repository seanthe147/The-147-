import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleWalletPassUrl } from "./google-wallet-link.ts";

const base = "https://app.example.test/";
const path = `/api/wallet/google-customer-pass?token=${"A".repeat(64)}`;

test("resolves only the same-origin HTTPS Google Wallet redirect path", () => {
  assert.equal(resolveGoogleWalletPassUrl(path, base), `${base.slice(0, -1)}${path}`);
  for (const invalid of [
    null, "", "https://evil.example.test" + path, "//evil.example.test" + path,
    "/\\evil.example.test" + path, "/api/wallet/customer-pass?token=" + "A".repeat(64),
    path + "#fragment", "/api/wallet/google-customer-pass", path + "&token=" + "A".repeat(64),
    "/api/wallet/google-customer-pass?token=short",
  ]) assert.equal(resolveGoogleWalletPassUrl(invalid, base), null);
  assert.equal(resolveGoogleWalletPassUrl(path, "http://app.example.test"), null);
  assert.equal(resolveGoogleWalletPassUrl(path, "not-a-url"), null);
});
