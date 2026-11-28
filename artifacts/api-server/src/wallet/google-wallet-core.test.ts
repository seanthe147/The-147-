import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  buildGoogleWalletClass, buildGoogleWalletObject, createGoogleWalletAccessAssertion,
  createGoogleWalletPassLink, createGoogleWalletSaveJwt, googleWalletClassId,
  googleWalletContentHash, googleWalletObjectId, GOOGLE_WALLET_LINK_LIFETIME_MS,
  GoogleWalletError, readGoogleWalletConfig, readGoogleWalletPassLink,
} from "./google-wallet-core.ts";

const secret = "google-wallet-test-secret-only-not-a-live-credential";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const config = readGoogleWalletConfig("3388000000023195735", JSON.stringify({
  client_email: "test-wallet@the147-test.iam.gserviceaccount.com",
  private_key: pem,
}));

function decode(part: string) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

test("Google Wallet config rejects missing or malformed private credentials without exposing them", () => {
  assert.throws(() => readGoogleWalletConfig(undefined, undefined), /not set up/);
  assert.throws(() => readGoogleWalletConfig("issuer", JSON.stringify({ client_email: "bad", private_key: "private-material" })), error => {
    assert.ok(error instanceof GoogleWalletError);
    assert.equal(error.message.includes("private-material"), false);
    return true;
  });
});

test("customer loyalty pass carries the exact Square QR and safe display fields", () => {
  const reference = "147ExistingSquareReference123";
  const objectId = googleWalletObjectId(config.issuerId, reference);
  const customer = {
    customerName: "Alex Customer", membershipType: "Platinum", loyaltyPoints: 1250,
  };
  const passClass = buildGoogleWalletClass(config.issuerId, "https://the147.example/assets/logo-147.png");
  const pass = buildGoogleWalletObject(objectId, passClass.id, reference, customer);
  assert.equal(passClass.id, googleWalletClassId(config.issuerId));
  assert.equal(passClass.programName, "THE 147 Rewards");
  assert.equal(pass.id, objectId);
  assert.equal(pass.barcode && (pass.barcode as { value: string }).value, reference);
  assert.equal((pass.barcode as { alternateText: string }).alternateText, customer.customerName);
  assert.equal(pass.accountName, customer.customerName);
  assert.equal((pass.textModulesData as Array<{ body: string }>)[0].body, customer.membershipType);
  assert.deepEqual(pass.loyaltyPoints, { label: "Points", balance: { string: "1,250" } });
  assert.equal(pass.notifyPreference, "NOTIFY_ON_UPDATE");
  assert.equal(passClass.issuerName, "The 147 Bradford");
  assert.equal(passClass.reviewStatus, "UNDER_REVIEW");
  assert.notEqual(objectId.includes(reference), true);
  assert.equal(googleWalletObjectId(config.issuerId, reference), objectId);
});

test("pass omits unavailable loyalty points and disables account-deleted passes", () => {
  const pass = buildGoogleWalletObject("issuer.customer_opaque", "issuer.the147Rewards", "147reference12345", {
    customerName: "Customer", membershipType: "Account unavailable", voided: true, loyaltyPoints: undefined,
  });
  assert.equal(pass.state, "INACTIVE");
  assert.equal("loyaltyPoints" in pass, false);
});

test("save JWT contains only an opaque object reference and has a verifiable signature", () => {
  const objectId = googleWalletObjectId(config.issuerId, "147ExistingSquareReference123");
  const jwt = createGoogleWalletSaveJwt(config, objectId, 1_800_000_000_000);
  const [header, body, signature] = jwt.split(".");
  assert.equal(decode(header).alg, "RS256");
  const claims = decode(body);
  assert.equal(claims.iss, config.clientEmail);
  assert.equal(claims.aud, "google");
  assert.equal(claims.typ, "savetowallet");
  assert.deepEqual(claims.payload.loyaltyObjects, [{ id: objectId }]);
  assert.equal(jwt.includes("147ExistingSquareReference123"), false);
  assert.equal(verify("RSA-SHA256", Buffer.from(`${header}.${body}`), publicKey, Buffer.from(signature, "base64url")), true);

  const assertion = createGoogleWalletAccessAssertion(config, 1_800_000_000_000);
  const [authHeader, authBody, authSignature] = assertion.split(".");
  const authClaims = decode(authBody);
  assert.equal(decode(authHeader).alg, "RS256");
  assert.equal(authClaims.scope, "https://www.googleapis.com/auth/wallet_object.issuer");
  assert.equal(authClaims.aud, "https://oauth2.googleapis.com/token");
  assert.equal(verify("RSA-SHA256", Buffer.from(`${authHeader}.${authBody}`), publicKey, Buffer.from(authSignature, "base64url")), true);
});

test("short Google Wallet redirect link is encrypted, scoped and expires", () => {
  const link = createGoogleWalletPassLink(41, secret, 10_000);
  const token = new URL(link.path, "https://example.test").searchParams.get("token")!;
  assert.equal(readGoogleWalletPassLink(token, secret, 10_000), 41);
  assert.equal(new Date(link.expiresAt).getTime(), 10_000 + GOOGLE_WALLET_LINK_LIFETIME_MS);
  assert.ok(!Buffer.from(token, "base64url").toString().includes("customerId"));
  assert.throws(() => readGoogleWalletPassLink(token, secret, 10_000 + GOOGLE_WALLET_LINK_LIFETIME_MS),
    error => error instanceof GoogleWalletError && error.status === 410);
  assert.throws(() => readGoogleWalletPassLink(token, "another-google-wallet-secret-long-enough", 10_000));
});

test("pass content hash changes when displayed data changes", () => {
  const details = { customerName: "Alex", membershipType: "VIP", loyaltyPoints: 1 };
  assert.notEqual(
    googleWalletContentHash("reference", details),
    googleWalletContentHash("reference", { ...details, membershipType: "Platinum" }),
  );
});
