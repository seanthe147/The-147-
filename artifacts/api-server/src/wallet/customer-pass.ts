import type { Express, RequestHandler } from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { storage } from "../storage";
import { customerTillAccess } from "../customer-till-access";
import { logger } from "../lib/logger";
import { loadPassSigner, passMembershipType, WalletPassError, type PassSigner } from "./pass-core";
import { registerWalletPassHandlers } from "./pass-handlers";

// Resolve identically in the bundled dist/index.mjs and the source module.
const sourceRoot = path.basename(path.dirname(fileURLToPath(import.meta.url))) === "dist"
  ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src")
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let imagesPromise: Promise<Record<string, Buffer>> | undefined;
function passImages() {
  if (!imagesPromise) {
    imagesPromise = (async () => {
      const source = readFileSync(path.join(sourceRoot, "templates/assets/logo-147.png"));
      const images: Record<string, Buffer> = {};
      for (const scale of [1, 2, 3]) {
        const suffix = scale === 1 ? "" : `@${scale}x`;
        images[`icon${suffix}.png`] = await sharp(source).resize(29 * scale, 29 * scale).png().toBuffer();
      }
      return images;
    })().catch(error => { imagesPromise = undefined; throw error; });
  }
  return imagesPromise;
}
let signerCache: { fingerprint: string; signer: PassSigner } | undefined;
function signer() {
  const base64 = process.env.APPLE_WALLET_P12_BASE64;
  const password = process.env.APPLE_WALLET_P12_PASSWORD;
  const fingerprint = createHash("sha256").update(base64 ?? "").update("\0").update(password ?? "").digest("hex");
  if (signerCache?.fingerprint === fingerprint && signerCache.signer.expiresAt.getTime() > Date.now()) {
    return signerCache.signer;
  }
  const identity = loadPassSigner(base64, password,
    readFileSync(path.join(sourceRoot, "wallet/AppleWWDRCAG4.pem"), "utf8"));
  signerCache = { fingerprint, signer: identity };
  return identity;
}
async function customerReference(id: number): Promise<string> {
  const customer = await storage.getCustomerById(id);
  if (!customer || (customer.expiresAt && customer.expiresAt.getTime() <= Date.now())) {
    throw new WalletPassError(403, "Your account is no longer available.");
  }
  const result = await customerTillAccess(customer, false);
  if (!result.eligible) throw new WalletPassError(403, "The customer pass is not enabled for your account yet.");
  if (!result.reference) throw new WalletPassError(409, "Set up your in-app till code before adding it to Wallet.");
  return result.reference;
}
export function registerCustomerWalletPass(app: Express, auth: RequestHandler) {
  registerWalletPassHandlers(app, auth, {
    signer,
    images: passImages,
    reference: customerReference,
    details: async id => {
      const [customer, subscription] = await Promise.all([
        storage.getCustomerById(id), storage.getLatestMembershipSubscriptionByCustomer(id),
      ]);
      if (!customer || (customer.expiresAt && customer.expiresAt.getTime() <= Date.now())) {
        throw new WalletPassError(403, "Your account is no longer available.");
      }
      const membershipType = passMembershipType(subscription);
      // Invitation-only groups may have no locally billed subscription.
      const access = await customerTillAccess(customer, false);
      if (!access.eligible) throw new WalletPassError(403, "Your account is no longer eligible for this pass.");
      return { customerName: customer.name,
        membershipType: membershipType === "No active membership" ? access.membershipType ?? membershipType : membershipType };
    },
    secret: () => process.env.SESSION_SECRET,
    unexpectedFailure: () => logger.warn("Customer Wallet pass could not be prepared"),
  });
}
