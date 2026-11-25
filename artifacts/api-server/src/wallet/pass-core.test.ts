import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import forge from "node-forge";
import express, { type Request, type RequestHandler } from "express";
import { registerWalletPassHandlers } from "./pass-handlers.ts";
import { publicCustomerTillCode, type TillOperation } from "../customer-till-public";
import {
  buildCustomerPass, createPassLink, loadPassSigner, PASS_LINK_LIFETIME_MS,
  PASS_TYPE_IDENTIFIER, readPassLink, WalletPassError, passMembershipType,
} from "./pass-core.ts";

const secret = "unit-test-wallet-secret-not-a-live-credential";
const now = Date.now();
const certKeys = forge.pki.rsa.generateKeyPair(2048);
const caKeys = forge.pki.rsa.generateKeyPair(2048);
const ca = forge.pki.createCertificate();
ca.publicKey = caKeys.publicKey;
ca.serialNumber = "01";
ca.validity.notBefore = new Date(now - 60_000);
ca.validity.notAfter = new Date(now + 86_400_000);
ca.setSubject([{ name: "commonName", value: "Test CA only" }]);
ca.setIssuer(ca.subject.attributes);
ca.setExtensions([{ name: "basicConstraints", cA: true }]);
ca.sign(caKeys.privateKey, forge.md.sha256.create());
const wwdr = forge.pki.certificateToPem(ca);

function identity(options: { uid?: string; team?: string; key?: forge.pki.rsa.PrivateKey; expired?: boolean } = {}) {
  const cert = forge.pki.createCertificate();
  cert.serialNumber = "02";
  cert.publicKey = certKeys.publicKey;
  cert.validity.notBefore = new Date(now - 120_000);
  cert.validity.notAfter = new Date(now + (options.expired ? -60_000 : 3_600_000));
  cert.setSubject([
    { name: "commonName", value: "Unit test pass" },
    { name: "organizationalUnitName", value: options.team ?? "TESTTEAM12" },
    { type: "0.9.2342.19200300.100.1.1", value: options.uid ?? PASS_TYPE_IDENTIFIER },
  ]);
  cert.setIssuer(ca.subject.attributes);
  cert.sign(caKeys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(options.key ?? certKeys.privateKey, cert, "test-password", { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary").toString("base64");
}
const validIdentity = identity();
const fixtureSigner = loadPassSigner(validIdentity, "test-password", wwdr, new Date(now));

/** Read the ZIP central directory to check the actual signed artifact, not just input objects. */
function unzip(bytes: Buffer): Record<string, Buffer> {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0);
  let offset = bytes.readUInt32LE(end + 16);
  const count = bytes.readUInt16LE(end + 10);
  const files: Record<string, Buffer> = {};
  for (let i = 0; i < count; i++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const compression = bytes.readUInt16LE(offset + 10);
    const size = bytes.readUInt32LE(offset + 20);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString();
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const data = bytes.subarray(start, start + size);
    files[name] = compression === 8 ? inflateRawSync(data) : data;
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

test("download capability is opaque, account scoped and expires in two minutes", () => {
  const link = createPassLink(13, secret, now);
  const token = new URL(link.path, "https://example.test").searchParams.get("token")!;
  assert.equal(readPassLink(token, secret, now), 13);
  assert.equal(new Date(link.expiresAt).getTime(), now + PASS_LINK_LIFETIME_MS);
  assert.ok(!Buffer.from(token, "base64url").toString().includes("customerId"));
  assert.notEqual(createPassLink(13, secret, now).path, link.path);
  assert.throws(() => readPassLink(token, secret, now + PASS_LINK_LIFETIME_MS), (e: unknown) => e instanceof WalletPassError && e.status === 410);
  assert.throws(() => readPassLink(token, "another-unit-test-secret-long-enough", now));
  const modified = `${token[0] === "A" ? "B" : "A"}${token.slice(1)}`;
  assert.throws(() => readPassLink(modified, secret, now));
});

test("rejects malformed tokens and absent signing configuration without exposing credentials", () => {
  for (const value of [undefined, "", [], "x".repeat(513), "invalid?query"]) assert.throws(() => readPassLink(value, secret, now));
  assert.throws(() => createPassLink(13, undefined, now), /temporarily unavailable/);
  assert.throws(() => loadPassSigner(undefined, undefined, wwdr), /not set up/);
  assert.throws(() => loadPassSigner(validIdentity, "WRONG-PRIVATE-PASSWORD", wwdr), (error: unknown) => {
    assert.ok(error instanceof WalletPassError);
    assert.ok(!error.message.includes("WRONG-PRIVATE-PASSWORD"));
    return true;
  });
});

test("accepts only a current matching pass certificate with a matching private key and trusted issuer", () => {
  assert.equal(fixtureSigner.teamIdentifier, "TESTTEAM12");
  assert.throws(() => loadPassSigner(identity({ uid: "pass.com.somebody.else" }), "test-password", wwdr));
  assert.throws(() => loadPassSigner(identity({ team: "bad" }), "test-password", wwdr));
  assert.throws(() => loadPassSigner(identity({ expired: true }), "test-password", wwdr));
  assert.throws(() => loadPassSigner(identity({ key: caKeys.privateKey }), "test-password", wwdr));
  const officialWwdr = readFileSync("src/wallet/AppleWWDRCAG4.pem", "utf8");
  assert.throws(() => loadPassSigner(validIdentity, "test-password", officialWwdr));
});

test("membership display handles held, expired, missing and legacy plans safely", () => {
  const now = new Date("2026-11-24T12:00:00Z");
  const plan = { name: "Pink", tier: "pink", active: true };
  const sub = { status: "active", currentPeriodEnd: "2026-12-01", plan };
  assert.equal(passMembershipType(sub, now), "Pink");
  assert.equal(passMembershipType({ ...sub, plan: { ...plan, tier: "black", name: "Black" } }, now), "Platinum");
  for (const status of ["paused", "frozen", "cancelled", "pending_payment", "pending_upgrade"]) {
    assert.equal(passMembershipType({ ...sub, status }, now), "No active membership");
  }
  for (const currentPeriodEnd of ["2026-11-23", "2026-11-24", "bad-date"]) {
    assert.equal(passMembershipType({ ...sub, currentPeriodEnd }, now), "No active membership");
  }
  assert.equal(passMembershipType(null, now), "No active membership");
  assert.equal(passMembershipType({ ...sub, plan: null }, now), "No active membership");
  assert.equal(passMembershipType({ ...sub, plan: { ...plan, active: false } }, now), "No active membership");
});

test("signed pkpass contains customer name and membership snapshot without exposing raw QR as text", () => {
  const icon = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lYQAAAAASUVORK5CYII=", "base64");
  const reference = "147-test-reference-12345";
  const details = { customerName: "Test Customer", membershipType: "Platinum", loyaltyPoints: 1234 };
  const files = unzip(buildCustomerPass(reference, fixtureSigner, { "icon.png": icon, "icon@2x.png": icon, "icon@3x.png": icon }, details));
  const data = JSON.parse(files["pass.json"].toString());
  const second = unzip(buildCustomerPass(reference, fixtureSigner, { "icon.png": icon }, details));
  assert.equal(data.passTypeIdentifier, PASS_TYPE_IDENTIFIER);
  assert.equal(data.teamIdentifier, "TESTTEAM12");
  assert.equal(data.logoText, "THE 147 Rewards");
  assert.equal(data.description, "THE 147 Rewards");
  assert.equal(data.serialNumber, JSON.parse(second["pass.json"].toString()).serialNumber);
  assert.equal(data.barcodes.length, 1);
  assert.equal(data.barcodes[0].format, "PKBarcodeFormatQR");
  assert.equal(data.barcodes[0].message, reference);
  assert.equal(data.barcodes[0].altText, details.customerName);
  assert.equal(data.generic.primaryFields[0].value, details.customerName);
  assert.equal(data.generic.secondaryFields[0].value, "Platinum");
  assert.equal(data.generic.auxiliaryFields[0].label, "POINTS");
  assert.equal(data.generic.auxiliaryFields[0].value, "1,234");
  assert.match(data.generic.backFields.find((f: { key: string }) => f.key === "snapshot").value, /not proof of current benefits/);
  assert.equal(data.sharingProhibited, true);
  for (const field of ["authenticationToken", "webServiceURL", "expirationDate", "nfc"]) assert.equal(data[field], undefined);
  const updates = { webServiceURL: "https://wallet.example.test/api/wallet", authenticationToken: "fixture-only-token-".repeat(3) };
  const renewed = unzip(buildCustomerPass(reference, fixtureSigner, { "icon.png": icon },
    { customerName: details.customerName, membershipType: "No active membership" }, updates));
  const renewedData = JSON.parse(renewed["pass.json"].toString());
  assert.equal(renewedData.serialNumber, data.serialNumber);
  assert.equal(renewedData.barcodes[0].message, reference);
  assert.equal(renewedData.authenticationToken, updates.authenticationToken);
  assert.equal(renewedData.webServiceURL, updates.webServiceURL);
  assert.equal(renewedData.generic.secondaryFields[0].value, "No active membership");
  assert.match(renewedData.generic.backFields.find((f: { key: string }) => f.key === "snapshot").value, /automatic membership updates/);
  const closed = unzip(buildCustomerPass(reference, fixtureSigner, { "icon.png": icon },
    { customerName: "Customer", membershipType: "Account unavailable", voided: true }, updates));
  assert.equal(JSON.parse(closed["pass.json"].toString()).voided, true);
  const notLinked = unzip(buildCustomerPass(reference, fixtureSigner, { "icon.png": icon },
    { customerName: details.customerName, membershipType: "No active membership", loyaltyPoints: null }));
  assert.equal(JSON.parse(notLinked["pass.json"].toString()).generic.auxiliaryFields[0].value, "Not linked");
  assert.ok(!files["pass.json"].toString().includes("@"));
  const manifest = JSON.parse(files["manifest.json"].toString());
  for (const [name, hash] of Object.entries(manifest)) assert.equal(createHash("sha1").update(files[name]).digest("hex"), hash);
  const signature = forge.asn1.fromDer(files.signature.toString("binary"));
  const signed = forge.pkcs7.messageFromAsn1(signature);
  assert.equal(forge.asn1.derToOid((signature.value as forge.asn1.Asn1[])[0].value as string), forge.pki.oids.signedData);
  assert.ok("certificates" in signed);
  assert.equal(signed.certificates.length, 2);
  assert.ok(files.signature.length > 500);
  const directory = mkdtempSync(path.join(tmpdir(), "wallet-signature-test-"));
  try {
    writeFileSync(path.join(directory, "signature"), files.signature);
    writeFileSync(path.join(directory, "manifest.json"), files["manifest.json"]);
    const verified = spawnSync("openssl", ["cms", "-verify", "-inform", "DER",
      "-in", path.join(directory, "signature"), "-content", path.join(directory, "manifest.json"),
      "-binary", "-noverify", "-out", path.join(directory, "verified")], { encoding: "utf8" });
    assert.equal(verified.status, 0, "Detached CMS signature should verify");
    assert.deepEqual(readFileSync(path.join(directory, "verified")), files["manifest.json"]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
  assert.throws(() => buildCustomerPass("unsafe@example.test", fixtureSigner, { "icon.png": icon }, details));
  assert.throws(() => buildCustomerPass(reference, fixtureSigner, { "icon.png": icon }, { ...details, customerName: " " }));
});

test("HTTP flow enforces account ownership, private downloads and fresh mapping checks", async () => {
  const app = express();
  let enabled = true;
  let signing = true;
  const lookedUp: number[] = [];
  const auth: RequestHandler = (req, res, next) => {
    const id = req.headers.authorization === "Bearer account-13" ? 13
      : req.headers.authorization === "Bearer account-99" ? 99 : null;
    if (!id) { res.status(401).json({ error: "Sign in required." }); return; }
    (req as Request & { customerId: number }).customerId = id;
    next();
  };
  const icon = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lYQAAAAASUVORK5CYII=", "base64");
  registerWalletPassHandlers(app, auth, {
    details: async id => {
      assert.equal(id, 13);
      return { customerName: "Test Customer", membershipType: "Pink" };
    },
    reference: async id => {
      lookedUp.push(id);
      if (!enabled || id !== 13) throw new WalletPassError(403, "Customer pass is not enabled.");
      return "147-test-reference-12345";
    },
    signer: () => {
      if (!signing) throw new WalletPassError(503, "Apple Wallet is not set up yet.");
      return fixtureSigner;
    },
    images: async () => ({ "icon.png": icon }),
    secret: () => secret,
    unexpectedFailure: () => assert.fail("Unexpected handler failure"),
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const issue = (token?: string) => fetch(`${origin}/api/customers/me/apple-wallet-pass-link?customerId=13`, {
    method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  try {
    assert.equal((await issue()).status, 401);
    assert.equal((await issue("account-99")).status, 403);
    assert.deepEqual(lookedUp, [99]); // caller-supplied customerId is ignored
    const linkResponse = await issue("account-13");
    assert.equal(linkResponse.status, 200);
    assert.match(linkResponse.headers.get("cache-control")!, /no-store/);
    const link = await linkResponse.json() as { path: string };
    const downloaded = await fetch(origin + link.path);
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.headers.get("content-type"), "application/vnd.apple.pkpass");
    assert.match(downloaded.headers.get("content-disposition")!, /\.pkpass/);
    assert.match(downloaded.headers.get("cache-control")!, /private.*no-store/);
    assert.equal(downloaded.headers.get("referrer-policy"), "no-referrer");
    const files = unzip(Buffer.from(await downloaded.arrayBuffer()));
    const downloadedPass = JSON.parse(files["pass.json"].toString());
    assert.equal(downloadedPass.barcodes[0].message, "147-test-reference-12345");
    assert.equal(downloadedPass.generic.primaryFields[0].value, "Test Customer");
    assert.equal(downloadedPass.generic.secondaryFields[0].value, "Pink");
    enabled = false;
    assert.equal((await fetch(origin + link.path)).status, 403); // account/mapping rechecked
    enabled = true;
    signing = false;
    assert.equal((await issue("account-13")).status, 503);
    assert.equal((await fetch(origin + link.path)).status, 503);
    assert.equal((await fetch(origin + "/api/wallet/customer-pass?token=broken")).status, 400);
    const expiredLink = createPassLink(13, secret, Date.now() - PASS_LINK_LIFETIME_MS - 1000);
    assert.equal((await fetch(origin + expiredLink.path)).status, 410);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("a newly provisioned non-member has exactly the same app and signed Wallet QR", async () => {
  const customer = { id: 55, email: "fixture@example.test", name: "Fixture Customer", emailVerified: true, squareCustomerId: null };
  let operation: TillOperation | null = null;
  let remote: { id: string; email_address: string; reference_id: string; version: number } | undefined;
  const deps = {
    emailHash: (email: string) => email,
    load: async () => operation,
    reserve: async (value: TillOperation) => (operation = value),
    claim: async (_id: number, phase: "create_sent" | "reference_sent") => {
      assert.equal(operation?.phase, "reserved"); operation!.phase = phase; return true;
    },
    bind: async () => {},
    findCustomers: async () => remote ? [remote] : [],
    searchReference: async (reference: string) => remote?.reference_id === reference ? [remote] : [],
    getCustomer: async () => remote!,
    setReference: async () => assert.fail("new customer already carries its QR"),
    create: async (_name: string, email: string, reference: string) =>
      (remote = { id: "FIXTURECUSTOMER55", email_address: email, reference_id: reference, version: 1 }),
  };
  const provisioned = await publicCustomerTillCode(customer, true, deps);
  const app = await publicCustomerTillCode(customer, false, deps);
  assert.equal(app.reference, provisioned.reference);
  const icon = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lYQAAAAASUVORK5CYII=", "base64");
  const files = unzip(buildCustomerPass(app.reference!, fixtureSigner, { "icon.png": icon },
    { customerName: customer.name, membershipType: passMembershipType(null) }));
  const pass = JSON.parse(files["pass.json"].toString());
  assert.equal(pass.barcodes[0].message, app.reference);
  assert.equal(pass.barcodes[0].altText, customer.name);
  assert.equal(pass.generic.secondaryFields[0].value, "No active membership");
});
