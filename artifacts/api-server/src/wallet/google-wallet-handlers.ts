import type { Express, Request, RequestHandler, Response } from "express";
import {
  CreateCustomerGoogleWalletPassLinkResponse,
  OpenCustomerGoogleWalletPassQueryParams,
} from "@workspace/api-zod";
import { TillCodeError } from "../customer-till-code-core";
import { GoogleWalletError, createGoogleWalletPassLink, readGoogleWalletPassLink, type GoogleWalletConfig, type GoogleWalletCustomerDetails } from "./google-wallet-core";
import type { GoogleWalletServiceDependencies } from "./google-wallet-service";
import { createGoogleWalletPassService, googleWalletConfig } from "./google-wallet-service";
import { logger } from "../lib/logger";

export type GoogleWalletHandlerDependencies = {
  reference: (customerId: number) => Promise<string>;
  details: (customerId: number, reference: string) => Promise<GoogleWalletCustomerDetails>;
  config?: () => GoogleWalletConfig;
  service?: ReturnType<typeof createGoogleWalletPassService>;
  serviceDependencies?: Partial<GoogleWalletServiceDependencies>;
  secret: () => string | undefined;
};

function privateResponse(res: Response) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
}

export function registerGoogleWalletPassHandlers(app: Express, auth: RequestHandler, deps: GoogleWalletHandlerDependencies) {
  const getConfig = deps.config ?? googleWalletConfig;
  const service = deps.service ?? createGoogleWalletPassService({
    ...deps.serviceDependencies,
    details: deps.details,
  });

  function fail(error: unknown, res: Response) {
    const expected = error instanceof GoogleWalletError || error instanceof TillCodeError;
    if (!expected) logger.warn("Google Wallet pass request failed");
    res.status(expected ? error.status : 503).json({
      error: expected ? error.message : "We couldn’t prepare your Google Wallet pass. Your in-app QR code still works.",
    });
  }

  app.post("/api/customers/me/google-wallet-pass-link", auth, async (req, res) => {
    privateResponse(res);
    try {
      const customerId = (req as typeof req & { customerId?: number }).customerId;
      if (!customerId) throw new GoogleWalletError(401, "Sign in required.");
      getConfig();
      const reference = await deps.reference(customerId);
      const details = await deps.details(customerId, reference);
      if (details.voided) throw new GoogleWalletError(409, "This customer pass needs staff review.");
      res.json(CreateCustomerGoogleWalletPassLinkResponse.parse(
        createGoogleWalletPassLink(customerId, deps.secret()),
      ));
    } catch (error) { fail(error, res); }
  });

  app.get("/api/wallet/google-customer-pass", async (req, res) => {
    privateResponse(res);
    try {
      const parsed = OpenCustomerGoogleWalletPassQueryParams.safeParse(req.query);
      if (!parsed.success) throw new GoogleWalletError(400, "This Google Wallet link is invalid. Open the app to try again.");
      const customerId = readGoogleWalletPassLink(parsed.data.token, deps.secret());
      // The link contains no readable customer identity. Recheck verified Square ownership
      // and current pass details before contacting Google or redirecting to its save page.
      const reference = await deps.reference(customerId);
      const details = await deps.details(customerId, reference);
      if (details.voided) throw new GoogleWalletError(409, "This customer pass needs staff review. Use your in-app QR code.");
      const url = await service.createSaveUrl(customerId, reference);
      res.redirect(302, url);
    } catch (error) { fail(error, res); }
  });
}
