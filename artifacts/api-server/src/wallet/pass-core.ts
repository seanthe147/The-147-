import { createCipheriv, createDecipheriv, createHash, createPublicKey, randomBytes, X509Certificate } from "node:crypto";
import forge from "node-forge";
import { PKPass } from "passkit-generator";

export const PASS_TYPE_IDENTIFIER = "pass.uk.co.the147.customer";
export const PASS_LINK_LIFETIME_MS = 2 * 60_000;

export class WalletPassError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export type PassSigner = {
  signerCert: string;
  signerKey: string;
  wwdr: string;
  teamIdentifier: string;
  expiresAt: Date;
};

/** Never include parser errors: they may contain certificate or key material. */
export function loadPassSigner(
  base64: string | undefined, password: string | undefined, wwdr: string, now = new Date(),
): PassSigner {
  if (!base64 || password === undefined) {
    throw new WalletPassError(503, "Apple Wallet is not set up yet. Please use your in-app QR code.");
  }
  try {
    const encoded = base64.replace(/\s+/g, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length > 100_000) throw new Error();
    const der = forge.asn1.fromDer(Buffer.from(encoded, "base64").toString("binary"));
    const p12 = forge.pkcs12.pkcs12FromAsn1(der, true, password);
    const bags = p12.safeContents.flatMap(contents => contents.safeBags);
    const keys = bags.flatMap(bag => bag.key ? [bag.key] : []);
    const certs = bags.flatMap(bag => bag.cert ? [bag.cert] : []);
    // Only accept a matching signing identity for this pass type.
    for (const cert of certs) {
      const uid = cert.subject.getField({ type: "0.9.2342.19200300.100.1.1" })?.value;
      const team = cert.subject.getField("OU")?.value;
      if (uid !== PASS_TYPE_IDENTIFIER || typeof team !== "string" || !/^[A-Z0-9]{10}$/.test(team)) continue;
      const signerCert = forge.pki.certificateToPem(cert);
      const x509 = new X509Certificate(signerCert);
      const issuer = new X509Certificate(wwdr);
      if (now < new Date(x509.validFrom) || now >= new Date(x509.validTo) ||
          now < new Date(issuer.validFrom) || now >= new Date(issuer.validTo) ||
          !x509.checkIssued(issuer) || !x509.verify(issuer.publicKey)) continue;
      for (const key of keys) {
        const signerKey = forge.pki.privateKeyToPem(key);
        // Node checks the complete public key, not just certificate names.
        const publicDer = createPublicKey(signerKey).export({ type: "spki", format: "der" });
        if (!x509.publicKey.export({ type: "spki", format: "der" }).equals(publicDer)) continue;
        return { signerCert, signerKey, wwdr, teamIdentifier: team, expiresAt: new Date(x509.validTo) };
      }
    }
  } catch {
    // Fail closed with an operator-actionable, non-sensitive message.
  }
  throw new WalletPassError(503, "The Apple Wallet signing certificate needs attention. Please use your in-app QR code.");
}

function linkKey(secret: string | undefined): Buffer {
  if (!secret || secret.length < 32) throw new WalletPassError(503, "Apple Wallet downloads are temporarily unavailable.");
  return createHash("sha256").update("the147-wallet-download-v1\0").update(secret).digest();
}

/** A short-lived capability, separate from customer login tokens. No identity is readable in its URL. */
export function createPassLink(customerId: number, secret: string | undefined, now = Date.now()) {
  if (!Number.isSafeInteger(customerId) || customerId < 1) throw new WalletPassError(400, "Invalid customer.");
  const iv = randomBytes(12);
  const expires = now + PASS_LINK_LIFETIME_MS;
  const cipher = createCipheriv("aes-256-gcm", linkKey(secret), iv);
  cipher.setAAD(Buffer.from("the147-wallet-v1"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ customerId, expires })), cipher.final()]);
  const token = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
  return { path: `/api/wallet/customer-pass?token=${token}`, expiresAt: new Date(expires).toISOString() };
}

export function readPassLink(token: unknown, secret: string | undefined, now = Date.now()): number {
  const key = linkKey(secret);
  if (typeof token !== "string" || token.length < 32 || token.length > 512 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new WalletPassError(400, "This Wallet link is invalid. Open the app to try again.");
  }
  let payload: { customerId: number; expires: number };
  try {
    const bytes = Buffer.from(token, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from("the147-wallet-v1"));
    decipher.setAuthTag(bytes.subarray(12, 28));
    payload = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
    if (!Number.isSafeInteger(payload.customerId) || payload.customerId < 1 ||
        !Number.isSafeInteger(payload.expires) || payload.expires > now + PASS_LINK_LIFETIME_MS) throw new Error();
  } catch {
    throw new WalletPassError(400, "This Wallet link is invalid. Open the app to try again.");
  }
  if (payload.expires <= now) throw new WalletPassError(410, "This Wallet link has expired. Open the app to get a new one.");
  return payload.customerId;
}

export type CustomerPassDetails = {
  customerName: string;
  membershipType: string;
  loyaltyPoints?: number | null;
  voided?: boolean;
};
export type PassUpdates = { webServiceURL: string; authenticationToken: string };
export const customerPassSerial = (reference: string) =>
  createHash("sha256").update(`the147-customer-pass:${reference}`).digest("hex");

/** Display snapshot only; never used to decide till benefits. */
export function passMembershipType(sub: {
  status: string; currentPeriodEnd: string | null;
  plan: { name: string; tier: string; active: boolean } | null;
} | null, now = new Date()): string {
  if (!sub?.plan || !sub.plan.active || sub.status !== "active") return "No active membership";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  // Period-end dates are exclusive, matching the billing system.
  if (sub.currentPeriodEnd && (!/^\d{4}-\d{2}-\d{2}$/.test(sub.currentPeriodEnd) ||
      sub.currentPeriodEnd <= today)) return "No active membership";
  return ["black", "maximum"].includes(sub.plan.tier.toLowerCase()) ? "Platinum" : sub.plan.name;
}

export function buildCustomerPass(reference: string, signer: PassSigner, images: Record<string, Buffer>,
  details: CustomerPassDetails, updates?: PassUpdates): Buffer {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(reference)) throw new WalletPassError(409, "Your customer code needs staff review.");
  if (!details.customerName.trim() || !details.membershipType.trim()) {
    throw new WalletPassError(409, "Your customer pass details need staff review.");
  }
  if (signer.expiresAt.getTime() <= Date.now()) throw new WalletPassError(503, "The Apple Wallet signing certificate needs renewal.");
  const pass = new PKPass(images, {
    wwdr: signer.wwdr, signerCert: signer.signerCert, signerKey: signer.signerKey,
  }, {
    formatVersion: 1,
    passTypeIdentifier: PASS_TYPE_IDENTIFIER,
    // Stable across downloads without disclosing Square IDs or the raw QR reference.
    serialNumber: customerPassSerial(reference),
    teamIdentifier: signer.teamIdentifier,
    organizationName: "The 147",
    description: "THE 147 Rewards",
    logoText: "THE 147 Rewards",
    backgroundColor: "rgb(6, 65, 169)",
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: "rgb(226, 235, 251)",
    sharingProhibited: true,
    ...(details.voided ? { voided: true } : {}),
    ...(updates ? { webServiceURL: updates.webServiceURL, authenticationToken: updates.authenticationToken } : {}),
  });
  pass.type = "generic";
  pass.primaryFields.push({ key: "customer", label: "CUSTOMER", value: details.customerName.trim() });
  pass.secondaryFields.push({ key: "membership", label: "MEMBERSHIP TYPE", value: details.membershipType.trim() });
  if (details.loyaltyPoints !== undefined) {
    pass.auxiliaryFields.push({
      key: "points",
      label: "POINTS",
      value: details.loyaltyPoints === null
        ? "Not linked"
        : new Intl.NumberFormat("en-GB").format(details.loyaltyPoints),
    });
  }
  pass.backFields.push(
    { key: "how", label: "Using your pass", value: "Staff: open Add customer in Square, then scan this code." },
    { key: "points-note", label: "Points balance", value: "This is your linked Square Loyalty balance. It can take a short time to refresh in Wallet." },
    { key: "snapshot", label: "Membership information", value: updates
      ? "This pass supports automatic membership updates when your iPhone is online and Wallet automatic updates are enabled. It is not proof of current benefits. Square checks current eligibility at the till."
      : "Membership type is a snapshot from when you saved this pass, not proof of current benefits. Save the pass again from the app after your plan changes. Square checks current eligibility at the till." },
    { key: "privacy", label: "Keep this pass private", value: "This code identifies your customer account only. It is not proof of age, identity, payment, or membership. Benefits and discounts are checked in Square." },
    { key: "support", label: "Need help?", value: "Ask The 147 staff to check your account link if scanning does not find the right customer." },
  );
  pass.setBarcodes({ format: "PKBarcodeFormatQR", message: reference, messageEncoding: "iso-8859-1", altText: details.customerName.trim() });
  return pass.getAsBuffer();
}
