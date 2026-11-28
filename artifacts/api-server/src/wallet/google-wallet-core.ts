import { createCipheriv, createDecipheriv, createHash, createPrivateKey, randomBytes, sign } from "node:crypto";

export const GOOGLE_WALLET_SCOPE = "https://www.googleapis.com/auth/wallet_object.issuer";
export const GOOGLE_WALLET_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_WALLET_API = "https://walletobjects.googleapis.com/walletobjects/v1";
export const GOOGLE_WALLET_SAVE_BASE = "https://pay.google.com/gp/v/save/";
export const GOOGLE_WALLET_LINK_LIFETIME_MS = 2 * 60_000;

export class GoogleWalletError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export type GoogleWalletConfig = {
  issuerId: string;
  clientEmail: string;
  privateKey: string;
};

export type GoogleWalletCustomerDetails = {
  customerName: string;
  membershipType: string;
  loyaltyPoints?: number | null;
  voided?: boolean;
};

type ServiceAccount = { client_email?: unknown; private_key?: unknown };

function encodeBase64Url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signJwt(claims: Record<string, unknown>, privateKey: string, header = { alg: "RS256", typ: "JWT" }) {
  const unsigned = `${encodeBase64Url(header)}.${encodeBase64Url(claims)}`;
  return `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), createPrivateKey(privateKey)).toString("base64url")}`;
}

export function readGoogleWalletConfig(issuerId: string | undefined, serviceAccountJson: string | undefined): GoogleWalletConfig {
  if (!issuerId || !serviceAccountJson) {
    throw new GoogleWalletError(503, "Google Wallet is not set up yet. Your in-app QR code still works.");
  }
  try {
    const cleanIssuerId = issuerId.trim();
    if (!/^\d{6,24}$/.test(cleanIssuerId) || serviceAccountJson.length > 32_000) throw new Error();
    const account = JSON.parse(serviceAccountJson) as ServiceAccount;
    if (typeof account.client_email !== "string" || !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(account.client_email) ||
        typeof account.private_key !== "string" || !account.private_key.includes("-----BEGIN PRIVATE KEY-----")) throw new Error();
    createPrivateKey(account.private_key);
    return { issuerId: cleanIssuerId, clientEmail: account.client_email, privateKey: account.private_key };
  } catch {
    throw new GoogleWalletError(503, "Google Wallet setup needs attention. Your in-app QR code still works.");
  }
}

export function googleWalletClassId(issuerId: string) {
  return `${issuerId}.the147Rewards`;
}

/** Opaque and stable; it does not expose a Square or local customer identifier. */
export function googleWalletObjectId(issuerId: string, reference: string) {
  const digest = createHash("sha256").update("the147-google-wallet-v1\0").update(reference).digest("hex").slice(0, 40);
  return `${issuerId}.customer_${digest}`;
}

export function buildGoogleWalletClass(issuerId: string, logoUrl: string) {
  const logo = new URL(logoUrl);
  if (logo.protocol !== "https:" || logo.username || logo.password || logo.search || logo.hash) {
    throw new GoogleWalletError(503, "Google Wallet branding is not configured securely.");
  }
  return {
    id: googleWalletClassId(issuerId),
    issuerName: "The 147 Bradford",
    programName: "THE 147 Rewards",
    programLogo: { sourceUri: { uri: logo.toString() }, contentDescription: { defaultValue: { language: "en-GB", value: "THE 147 Rewards" } } },
    reviewStatus: "UNDER_REVIEW",
    hexBackgroundColor: "#0641A9",
    accountNameLabel: "Member",
    accountIdLabel: "Customer code",
  };
}

export function buildGoogleWalletObject(
  id: string,
  classId: string,
  reference: string,
  details: GoogleWalletCustomerDetails,
) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(reference) || !details.customerName.trim() || !details.membershipType.trim()) {
    throw new GoogleWalletError(409, "Your customer pass details need staff review.");
  }
  const object: Record<string, unknown> = {
    id,
    classId,
    state: details.voided ? "INACTIVE" : "ACTIVE",
    accountName: details.customerName.trim(),
    barcode: { type: "QR_CODE", value: reference, alternateText: details.customerName.trim() },
    notifyPreference: "NOTIFY_ON_UPDATE",
    textModulesData: [
      { id: "membership", header: "Membership", body: details.membershipType.trim() },
    ],
  };
  if (details.loyaltyPoints !== undefined && details.loyaltyPoints !== null &&
      Number.isSafeInteger(details.loyaltyPoints) && details.loyaltyPoints >= 0) {
    object.loyaltyPoints = {
      label: "Points",
      balance: { string: new Intl.NumberFormat("en-GB").format(details.loyaltyPoints) },
    };
  }
  return object;
}

export function googleWalletContentHash(reference: string, details: GoogleWalletCustomerDetails) {
  return createHash("sha256").update(JSON.stringify({
    format: 1, reference, customerName: details.customerName,
    membershipType: details.membershipType, loyaltyPoints: details.loyaltyPoints, voided: !!details.voided,
  })).digest("hex");
}

export function createGoogleWalletSaveJwt(config: GoogleWalletConfig, objectId: string, now = Date.now()) {
  // The loyalty object is created first through the Wallet Objects API. The
  // save JWT references only that opaque object ID, not customer PII or QR data.
  return signJwt({
    iss: config.clientEmail,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(now / 1000),
    payload: { loyaltyObjects: [{ id: objectId }] },
  }, config.privateKey);
}

export function createGoogleWalletAccessAssertion(config: GoogleWalletConfig, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  return signJwt({
    iss: config.clientEmail,
    scope: GOOGLE_WALLET_SCOPE,
    aud: GOOGLE_WALLET_TOKEN_URL,
    iat: issuedAt,
    exp: issuedAt + 3600,
  }, config.privateKey);
}

function linkKey(secret: string | undefined) {
  if (!secret || secret.length < 32) {
    throw new GoogleWalletError(503, "Google Wallet links are temporarily unavailable. Your in-app QR code still works.");
  }
  return createHash("sha256").update("the147-google-wallet-link-v1\0").update(secret).digest();
}

/** Short-lived capability for a browser redirect, isolated from app login tokens and Apple pass links. */
export function createGoogleWalletPassLink(customerId: number, secret: string | undefined, now = Date.now()) {
  if (!Number.isSafeInteger(customerId) || customerId < 1) throw new GoogleWalletError(400, "Invalid customer.");
  const iv = randomBytes(12);
  const expires = now + GOOGLE_WALLET_LINK_LIFETIME_MS;
  const cipher = createCipheriv("aes-256-gcm", linkKey(secret), iv);
  cipher.setAAD(Buffer.from("the147-google-wallet-link-v1"));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ customerId, expires })), cipher.final()]);
  const token = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
  return { path: `/api/wallet/google-customer-pass?token=${token}`, expiresAt: new Date(expires).toISOString() };
}

export function readGoogleWalletPassLink(token: unknown, secret: string | undefined, now = Date.now()): number {
  const key = linkKey(secret);
  if (typeof token !== "string" || token.length < 32 || token.length > 512 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    throw new GoogleWalletError(400, "This Google Wallet link is invalid. Open the app to try again.");
  }
  try {
    const bytes = Buffer.from(token, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from("the147-google-wallet-link-v1"));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const payload = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8")) as {
      customerId?: unknown; expires?: unknown;
    };
    if (!Number.isSafeInteger(payload.customerId) || Number(payload.customerId) < 1 ||
        !Number.isSafeInteger(payload.expires) || Number(payload.expires) > now + GOOGLE_WALLET_LINK_LIFETIME_MS) throw new Error();
    if (Number(payload.expires) <= now) throw new GoogleWalletError(410, "This Google Wallet link has expired. Open the app to get a new one.");
    return Number(payload.customerId);
  } catch (error) {
    if (error instanceof GoogleWalletError) throw error;
    throw new GoogleWalletError(400, "This Google Wallet link is invalid. Open the app to try again.");
  }
}
