import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import {
  RegisterCustomerWalletDeviceParams, RegisterCustomerWalletDeviceBody,
  UnregisterCustomerWalletDeviceParams, DownloadUpdatedCustomerWalletPassParams,
  GetUpdatedCustomerWalletPassesQueryParams, GetUpdatedCustomerWalletPassesResponse,
  ReceiveCustomerWalletLogBody,
} from "@workspace/api-zod";

export type WalletProtocolDependencies<P> = {
  get: (serial: string) => Promise<P | undefined>;
  authorized: (pass: P | undefined, authorization: string | undefined) => boolean;
  register: (pass: P, deviceId: string, pushToken: string) => Promise<boolean>;
  unregister: (serial: string, deviceId: string) => Promise<void>;
  list: (deviceId: string, since?: number) => Promise<{ serialNumbers: string[]; lastUpdated: string } | null>;
  download: (pass: P) => Promise<Buffer>;
  failed: () => void;
};
export function registerWalletUpdateProtocol<P>(app: Express, deps: WalletProtocolDependencies<P>) {
  const root = "/api/wallet/v1";
  app.use(root, rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }));
  app.use(root, (_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    next();
  });
  const fail = (res: Response) => { deps.failed(); res.status(503).json({ error: "Wallet updates are temporarily unavailable." }); };
  async function authenticate(req: Request, res: Response, serial: string) {
    const pass = await deps.get(serial);
    if (!deps.authorized(pass, req.get("Authorization"))) {
      res.sendStatus(401);
      return undefined;
    }
    return pass;
  }
  const registration = root + "/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier/:serialNumber";
  app.post(registration, async (req, res) => {
    const params = RegisterCustomerWalletDeviceParams.safeParse(req.params);
    const body = RegisterCustomerWalletDeviceBody.safeParse(req.body);
    if (!params.success || !body.success || body.data.pushToken.length % 2) { res.sendStatus(400); return; }
    try {
      const pass = await authenticate(req, res, params.data.serialNumber);
      if (!pass) return;
      const created = await deps.register(pass, params.data.deviceLibraryIdentifier, body.data.pushToken);
      res.sendStatus(created ? 201 : 200);
    } catch { fail(res); }
  });
  app.delete(registration, async (req, res) => {
    const params = UnregisterCustomerWalletDeviceParams.safeParse(req.params);
    if (!params.success) { res.sendStatus(400); return; }
    try {
      const pass = await authenticate(req, res, params.data.serialNumber);
      if (!pass) return;
      await deps.unregister(params.data.serialNumber, params.data.deviceLibraryIdentifier);
      res.sendStatus(200);
    } catch { fail(res); }
  });
  app.get(root + "/devices/:deviceLibraryIdentifier/registrations/:passTypeIdentifier", async (req, res) => {
    // Same generated path constraints as registration, with no serial in Apple's list endpoint.
    const params = RegisterCustomerWalletDeviceParams.omit({ serialNumber: true }).safeParse(req.params);
    const query = GetUpdatedCustomerWalletPassesQueryParams.safeParse(req.query);
    if (!params.success || !query.success) { res.sendStatus(400); return; }
    try {
      const since = query.data.passesUpdatedSince === undefined ? undefined : Number(query.data.passesUpdatedSince);
      if (since !== undefined && !Number.isSafeInteger(since)) { res.sendStatus(400); return; }
      const result = await deps.list(params.data.deviceLibraryIdentifier, since);
      if (!result) { res.sendStatus(204); return; }
      res.json(GetUpdatedCustomerWalletPassesResponse.parse(result));
    } catch { fail(res); }
  });
  app.get(root + "/passes/:passTypeIdentifier/:serialNumber", async (req, res) => {
    const params = DownloadUpdatedCustomerWalletPassParams.safeParse(req.params);
    if (!params.success) { res.sendStatus(400); return; }
    try {
      const pass = await authenticate(req, res, params.data.serialNumber);
      if (!pass) return;
      const contents = await deps.download(pass);
      res.type("application/vnd.apple.pkpass").send(contents);
    } catch { fail(res); }
  });
  app.post(root + "/log", (req, res) => {
    if (!ReceiveCustomerWalletLogBody.safeParse(req.body).success) { res.sendStatus(400); return; }
    // Wallet log content can contain device identifiers and credentials. Acknowledge, never retain it.
    res.sendStatus(200);
  });
}
