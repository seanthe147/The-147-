import type { Express, Request, RequestHandler, Response } from "express";
import { CreateCustomerAppleWalletPassLinkResponse, DownloadCustomerAppleWalletPassQueryParams } from "@workspace/api-zod";
import { TillCodeError } from "../customer-till-code-core";
import { buildCustomerPass, createPassLink, readPassLink, WalletPassError, type PassSigner, type CustomerPassDetails, type PassUpdates } from "./pass-core";

export type WalletPassDependencies = {
  reference: (id: number) => Promise<string>;
  details: (id: number, reference: string) => Promise<CustomerPassDetails>;
  signer: () => PassSigner;
  images: () => Promise<Record<string, Buffer>>;
  secret: () => string | undefined;
  unexpectedFailure: () => void;
  updates?: (id: number, reference: string, details: CustomerPassDetails) => Promise<PassUpdates | undefined>;
};
function privateResponse(res: Response) {
  res.setHeader("Cache-Control", "private, no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
}

export function registerWalletPassHandlers(app: Express, auth: RequestHandler, deps: WalletPassDependencies) {
  function fail(error: unknown, res: Response) {
    const expected = error instanceof WalletPassError || error instanceof TillCodeError;
    if (!expected) deps.unexpectedFailure();
    res.status(expected ? error.status : 503).json({
      error: expected ? error.message : "We couldn’t prepare your Wallet pass. Please try again shortly.",
    });
  }
  // Safari cannot forward the app's Authorization header. Issue a scoped capability instead;
  // never put a customer login/session token in a URL.
  app.post("/api/customers/me/apple-wallet-pass-link", auth, async (req, res) => {
    privateResponse(res);
    try {
      const id = (req as Request & { customerId?: number }).customerId;
      if (!id) throw new WalletPassError(401, "Sign in required.");
      deps.signer();
      await deps.reference(id);
      res.json(CreateCustomerAppleWalletPassLinkResponse.parse(createPassLink(id, deps.secret())));
    } catch (error) { fail(error, res); }
  });
  app.get("/api/wallet/customer-pass", async (req, res) => {
    privateResponse(res);
    try {
      const parsed = DownloadCustomerAppleWalletPassQueryParams.safeParse(req.query);
      if (!parsed.success) throw new WalletPassError(400, "This Wallet link is invalid. Open the app to try again.");
      const id = readPassLink(parsed.data.token, deps.secret());
      // Recheck account and Square mapping on download, including links issued before a change.
      const reference = await deps.reference(id);
      const details = await deps.details(id, reference);
      const updates = await deps.updates?.(id, reference, details);
      const pass = buildCustomerPass(reference, deps.signer(), await deps.images(), details, updates);
      res.setHeader("Content-Type", "application/vnd.apple.pkpass");
      res.setHeader("Content-Disposition", 'attachment; filename="The147-Customer.pkpass"');
      res.send(pass);
    } catch (error) { fail(error, res); }
  });
}
