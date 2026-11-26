import { createHash } from "node:crypto";
import type { Express } from "express";
import type { CustomerWalletPass } from "@workspace/db";
import { decrypt } from "../encryption";
import { logger } from "../lib/logger";
import { buildCustomerPass, WalletPassError, type CustomerPassDetails, type PassSigner, type PassUpdates } from "./pass-core";
import * as store from "./update-store";
import { registerWalletUpdateProtocol } from "./update-protocol";
import { sendWalletHint } from "./apns";

export function walletUpdateURL(): string | undefined {
  const value = process.env.APPLE_WALLET_WEB_SERVICE_URL;
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      url.pathname !== "/api/wallet") throw new Error("Invalid Apple Wallet web service URL");
  return url.toString().replace(/\/$/, "");
}
export function walletContentHash(details: CustomerPassDetails) {
  return createHash("sha256").update(JSON.stringify({
    // Increment the format number when existing devices need a template/branding refresh.
    format: 2, customerName: details.customerName, membershipType: details.membershipType,
    loyaltyPoints: details.loyaltyPoints, voided: !!details.voided,
  })).digest("hex");
}
export type WalletUpdateDependencies = {
  signer: () => PassSigner;
  images: () => Promise<Record<string, Buffer>>;
  details: (customerId: number | null, reference: string) => Promise<CustomerPassDetails>;
  repository?: typeof store;
  notify?: typeof sendWalletHint;
  enabled?: () => boolean;
  url?: () => string | undefined;
};
export function createWalletUpdateService(app: Express, deps: WalletUpdateDependencies) {
  const repository = deps.repository ?? store;
  const notify = deps.notify ?? sendWalletHint;
  const getURL = deps.url ?? walletUpdateURL;
  const updatesFor = (pass: CustomerWalletPass): PassUpdates => {
    const webServiceURL = getURL();
    if (!webServiceURL) throw new WalletPassError(503, "Wallet updates need server configuration.");
    return { webServiceURL, authenticationToken: decrypt(pass.tokenEncrypted) };
  };
  async function snapshot(pass: CustomerWalletPass) {
    const reference = decrypt(pass.referenceEncrypted);
    const details = await deps.details(pass.customerId, reference);
    const contentHash = walletContentHash(details);
    const updated = await repository.commitPassContent(pass, contentHash);
    if (!updated || updated.contentHash !== contentHash) {
      throw new WalletPassError(503, "Your membership changed while updating the pass. Please retry.");
    }
    return { pass: updated, reference, details };
  }
  async function download(pass: CustomerWalletPass) {
    // No rollout eligibility check here: a previously issued pass must receive expiry/hold/downgrade.
    const current = await repository.getUpdatePass(pass.serial);
    if (!current) throw new WalletPassError(401, "This pass is no longer registered.");
    const data = await snapshot(current);
    return buildCustomerPass(data.reference, deps.signer(), await deps.images(), data.details, updatesFor(data.pass));
  }
  registerWalletUpdateProtocol(app, {
    get: repository.getUpdatePass, authorized: repository.passAuthorized,
    register: repository.registerUpdateDevice, unregister: repository.unregisterUpdateDevice,
    list: repository.listUpdatedPasses, download,
    failed: () => logger.warn("Apple Wallet update request failed"),
  });

  let running = false;
  async function reconcile() {
    if (running || !(deps.enabled?.() ?? process.env.NODE_ENV === "production") || !getURL()) return;
    running = true;
    try {
      for (let batch = 0; batch < 10; batch++) {
        const [work] = await repository.claimUpdateWork();
        if (!work) break;
        let revision = work.revision;
        try {
          const current = await snapshot(work);
          revision = current.pass.revision;
          if (revision > current.pass.notifiedRevision) {
            const identity = deps.signer();
            for (const device of await repository.passDevices(work.serial)) {
              await repository.renewUpdateLease(work.serial);
              const result = await notify(decrypt(device.pushTokenEncrypted), work.serial, identity);
              if (result === "invalid") await repository.removeInvalidDevice(device.deviceHash, device.pushTokenEncrypted);
            }
          }
          await repository.finishUpdateWork(work.serial, revision, 0);
        } catch {
          await repository.finishUpdateWork(work.serial, revision, work.failures + 1);
          logger.warn("Apple Wallet refresh failed; a durable retry was scheduled");
        }
      }
    } catch {
      logger.warn("Apple Wallet update reconciliation is temporarily unavailable");
    } finally { running = false; }
  }
  const timer = setInterval(() => { void reconcile().catch(() => logger.warn("Apple Wallet worker needs configuration")); }, 30_000);
  timer.unref();
  return {
    async prepare(customerId: number, reference: string, details: CustomerPassDetails): Promise<PassUpdates | undefined> {
      if (!getURL()) return undefined; // Existing snapshot flow remains available until configured.
      const pass = await repository.ensureUpdatePass(customerId, reference);
      const hash = walletContentHash(details);
      const committed = await repository.commitPassContent(pass, hash);
      if (!committed || committed.contentHash !== hash) {
        throw new WalletPassError(503, "Your membership changed while preparing this pass. Please retry.");
      }
      return updatesFor(pass);
    },
    reconcile,
  };
}
