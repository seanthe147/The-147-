import test from "node:test";
import assert from "node:assert/strict";
import { resolveWalletPassUrl } from "./customer-wallet-link.ts";

const base = "https://app.example.test/";
const token = "A".repeat(64);
const path = `/api/wallet/customer-pass?token=${token}`;
test("opens only the same-origin HTTPS pass path and a single scoped token", () => {
  assert.equal(resolveWalletPassUrl(path, base), `${base.slice(0, -1)}${path}`);
  for (const invalid of [
    null, "", "https://evil.example.test" + path, "//evil.example.test" + path,
    "/\\evil.example.test" + path, "/api/wallet/another-pass?token=" + token,
    path + "#fragment", "/api/wallet/customer-pass", path + "&token=" + token,
    "/api/wallet/customer-pass?token=short",
  ]) assert.equal(resolveWalletPassUrl(invalid, base), null);
  assert.equal(resolveWalletPassUrl(path, "http://app.example.test"), null);
  assert.equal(resolveWalletPassUrl(path, "not-a-url"), null);
});
