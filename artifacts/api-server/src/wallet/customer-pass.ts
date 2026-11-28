import type { Express, RequestHandler } from "express";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { storage } from "../storage";
import { customerTillAccess } from "../customer-till-access";
import {
  findSquareCustomersForTill, getLoyaltyAccount, getSquareCustomer,
  searchLoyaltyAccountByCustomerId, SquareError,
} from "../square";
import { logger } from "../lib/logger";
import { loadPassSigner, WalletPassError, type PassSigner } from "./pass-core";
import { registerWalletPassHandlers } from "./pass-handlers";
import { registerGoogleWalletPassHandlers } from "./google-wallet-handlers";
import { createWalletUpdateService } from "./update-service";
import { resolvePassDetails, unavailablePassCustomer } from "./pass-details";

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
  async function currentDetails(id: number | null, reference: string) {
    const customer = id === null ? undefined : await storage.getCustomerById(id);
    if (unavailablePassCustomer(customer)) {
      return { customerName: "Customer", membershipType: "Account unavailable", voided: true };
    }
    if (!customer) throw new WalletPassError(403, "Your account is no longer available.");
    // Existing passes retain their update capability even outside the issuance cohort.
    // Verify ownership without changing Square references, groups, subscriptions or payments.
    let matches;
    try {
      matches = customer.squareCustomerId ? [await getSquareCustomer(customer.squareCustomerId)]
        : await findSquareCustomersForTill(customer.email);
    } catch (error) {
      if (error instanceof SquareError && error.statusCode === 404) matches = [];
      else throw error; // Outages are retried, never reported as a confirmed loss of membership.
    }
    const [subscription, plans] = await Promise.all([
      storage.getLatestMembershipSubscriptionByCustomer(customer.id), storage.getMembershipPlans(true),
    ]);
    let loyaltyPoints: number | null | undefined = null;
    try {
      let accountId = customer.squareLoyaltyAccountId;
      if (!accountId && customer.squareCustomerId) {
        accountId = (await searchLoyaltyAccountByCustomerId(customer.squareCustomerId))?.id ?? null;
      }
      if (accountId) {
        const account = await getLoyaltyAccount(accountId);
        const balance = Number(account?.balance);
        loyaltyPoints = Number.isSafeInteger(balance) && balance >= 0 ? balance : undefined;
      }
    } catch {
      // Points are supplementary display data; a temporary Square error must
      // not block pass downloads or erase the independently resolved plan.
      loyaltyPoints = undefined;
    }
    return resolvePassDetails(customer, reference, matches, subscription, plans, new Date(), loyaltyPoints);
  }
  const updates = createWalletUpdateService(app, { signer, images: passImages, details: currentDetails });
  registerWalletPassHandlers(app, auth, {
    signer,
    images: passImages,
    reference: customerReference,
    details: currentDetails,
    updates: updates.prepare,
    secret: () => process.env.SESSION_SECRET,
    unexpectedFailure: () => logger.warn("Customer Wallet pass could not be prepared"),
  });
  registerGoogleWalletPassHandlers(app, auth, {
    reference: customerReference,
    details: currentDetails,
    secret: () => process.env.SESSION_SECRET,
  });
}
