import { createHash } from "node:crypto";
import type { CustomerGoogleWalletPass } from "@workspace/db";
import { logger } from "../lib/logger";
import {
  buildGoogleWalletObject, createGoogleWalletSaveJwt, GoogleWalletError,
  googleWalletClassId, googleWalletContentHash, googleWalletObjectId,
  readGoogleWalletConfig, type GoogleWalletConfig, type GoogleWalletCustomerDetails,
} from "./google-wallet-core";
import { GoogleWalletApi } from "./google-wallet-api";
import * as store from "./google-wallet-store";

export function googleWalletConfig(): GoogleWalletConfig {
  return readGoogleWalletConfig(
    process.env.GOOGLE_WALLET_ISSUER_ID,
    process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_JSON,
  );
}

export function googleWalletLogoUrl(): string {
  const publicUrl = process.env.PUBLIC_APP_URL?.trim();
  const replitDomains = process.env.REPLIT_DOMAINS?.trim();
  const devDomain = process.env.REPLIT_DEV_DOMAIN?.trim();
  const base = publicUrl || (replitDomains ? `https://${replitDomains.split(",")[0].trim()}` : devDomain ? `https://${devDomain}` : "");
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
      throw new Error();
    }
    return new URL("/assets/logo-147.png", url).toString();
  } catch {
    throw new GoogleWalletError(503, "Google Wallet needs a public HTTPS app address. Your in-app QR code still works.");
  }
}

export type GoogleWalletServiceDependencies = {
  config?: () => GoogleWalletConfig;
  logoUrl?: () => string;
  details: (customerId: number | null, reference: string) => Promise<GoogleWalletCustomerDetails>;
  repository?: typeof store;
  enabled?: () => boolean;
};

export function createGoogleWalletPassService(deps: GoogleWalletServiceDependencies) {
  const repository = deps.repository ?? store;
  const getConfig = deps.config ?? googleWalletConfig;
  const getLogoUrl = deps.logoUrl ?? googleWalletLogoUrl;
  let apiCache: { fingerprint: string; api: GoogleWalletApi } | undefined;
  function apiFor(config: GoogleWalletConfig) {
    const fingerprint = createHash("sha256")
      .update(config.clientEmail).update("\0").update(config.privateKey).digest("hex");
    if (!apiCache || apiCache.fingerprint !== fingerprint) {
      apiCache = { fingerprint, api: new GoogleWalletApi(config) };
    }
    return apiCache.api;
  }

  async function sync(pass: CustomerGoogleWalletPass, config: GoogleWalletConfig) {
    const reference = repository.decryptGoogleWalletReference(pass);
    const details = await deps.details(pass.customerId, reference);
    const nextHash = googleWalletContentHash(reference, details);
    if (pass.contentHash === nextHash) return details;
    const api = apiFor(config);
    const classId = googleWalletClassId(config.issuerId);
    const objectId = googleWalletObjectId(config.issuerId, reference);
    await api.ensureClass(config.issuerId, getLogoUrl());
    await api.upsertObject(buildGoogleWalletObject(objectId, classId, reference, details));
    if (!await repository.commitGoogleWalletPassContent(pass, nextHash)) {
      throw new GoogleWalletError(503, "Your pass changed while it was being updated. Please retry.");
    }
    return details;
  }

  async function createSaveUrl(customerId: number, reference: string): Promise<string> {
    const config = getConfig();
    const objectId = googleWalletObjectId(config.issuerId, reference);
    const reserved = await repository.ensureGoogleWalletPass(customerId, config.issuerId, reference);
    const pass = await repository.claimGoogleWalletPass(reserved.objectId);
    if (!pass) throw new GoogleWalletError(503, "Your Wallet pass is already being prepared. Please try again shortly.");
    let failed = true;
    try {
      const details = await sync(pass, config);
      if (details.voided) {
        throw new GoogleWalletError(409, "This customer pass needs staff review. Your in-app QR code still works.");
      }
      const signed = createGoogleWalletSaveJwt(config, objectId);
      failed = false;
      return `https://pay.google.com/gp/v/save/${signed}`;
    } finally {
      await repository.finishGoogleWalletPass(pass, failed);
    }
  }

  async function reconcile() {
    if (!(deps.enabled?.() ?? process.env.NODE_ENV === "production")) return;
    let config: GoogleWalletConfig;
    try { config = getConfig(); } catch { return; }
    const due = await repository.claimDueGoogleWalletPasses(10);
    for (const pass of due) {
      let failed = true;
      try {
        await sync(pass, config);
        failed = false;
      } catch {
        logger.warn("Google Wallet pass refresh failed; a retry was scheduled");
      } finally {
        await repository.finishGoogleWalletPass(pass, failed).catch(() => {
          logger.warn("Google Wallet pass refresh lease could not be cleared");
        });
      }
    }
  }

  const timer = setInterval(() => {
    void reconcile().catch(() => logger.warn("Google Wallet reconciliation is temporarily unavailable"));
  }, 30_000);
  timer.unref();

  return { createSaveUrl, reconcile };
}
