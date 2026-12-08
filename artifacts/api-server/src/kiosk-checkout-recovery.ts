import { createHash, randomBytes } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import { kioskPaymentState } from "./kiosk-receipts.ts";

export type Attempt = {
  tokenHash: string; state: string; phase: string; requestHash: string | null;
  result: any; createdAt: Date; updatedAt: Date;
};
export interface AttemptStore {
  create(tokenHash: string): Promise<void>;
  read(tokenHash: string): Promise<Attempt | undefined>;
  reserve(tokenHash: string, requestHash: string): Promise<boolean>;
  update(tokenHash: string, patch: Partial<Pick<Attempt, "state" | "phase" | "result">>): Promise<void>;
  close(tokenHash: string): Promise<boolean>;
}
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const tokenHash = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? hash(value) : null;
function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().filter(key => key !== "attemptToken")
      .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function registerKioskCheckoutRecovery(app: Express, deps: {
  store: AttemptStore;
  getOrder: (id: number) => Promise<{ status: string } | null | undefined>;
  reconcileAttempt?: (attempt: Attempt) => Promise<void>;
  limited: (req: Request) => boolean;
  warn: (message: string) => void;
}) {
  const headers = (res: Response) => res.setHeader("Cache-Control", "no-store");
  app.post("/api/orders/kiosk-attempt", async (req, res) => {
    headers(res);
    if (deps.limited(req)) { res.status(429).json({ message: "Please wait before trying again." }); return; }
    try {
      const token = randomBytes(32).toString("hex");
      await deps.store.create(hash(token));
      res.json({ attemptToken: token });
    } catch {
      res.status(503).json({ message: "Cannot safely start checkout. No payment was requested." });
    }
  });
  app.post("/api/orders/kiosk-recovery", async (req, res) => {
    headers(res);
    if (deps.limited(req)) { res.status(429).json({ message: "Please wait before checking again." }); return; }
    const key = tokenHash(req.body?.attemptToken);
    if (!key) { res.status(400).json({ message: "Invalid recovery code." }); return; }
    try {
      const row = await deps.store.read(key);
      if (!row) { res.status(404).json({ message: "Ask staff to check this payment. Do not pay again." }); return; }
      let paymentStatus = "pending";
      if (row.result?.appOrderId) {
        let order = await deps.getOrder(row.result.appOrderId);
        if (order && kioskPaymentState(order.status) === "pending" && deps.reconcileAttempt) {
          try {
            await deps.reconcileAttempt(row);
            order = await deps.getOrder(row.result.appOrderId);
          } catch (err: any) {
            deps.warn(`Kiosk recovery read-only reconciliation deferred: ${err?.message || err}`);
          }
        }
        if (order) paymentStatus = kioskPaymentState(order.status);
      }
      res.json({
        state: row.state, paymentStatus,
        ...(row.result?.appOrderId ? { checkout: row.result } : {}),
        message: row.state === "ready" || row.state === "rejected"
          ? "No card payment was requested. You can safely return to your basket."
          : "Checking the original payment. Do not pay again. Ask staff if this does not resolve.",
      });
    } catch {
      res.status(503).json({ message: "Cannot check payment yet. Do not pay again." });
    }
  });
  app.post("/api/orders/kiosk-attempt/close", async (req, res) => {
    headers(res);
    if (deps.limited(req)) { res.status(429).json({ message: "Please wait." }); return; }
    const key = tokenHash(req.body?.attemptToken);
    if (!key) { res.status(400).json({ message: "Invalid recovery code." }); return; }
    try {
      const closed = await deps.store.close(key);
      if (!closed) { res.status(409).json({ message: "This payment needs checking. Do not pay again." }); return; }
      res.json({ closed: true });
    } catch {
      res.status(503).json({ message: "Cannot verify cancellation. Do not pay again." });
    }
  });

  const guard: RequestHandler = async (req, res, next) => {
    headers(res);
    const key = tokenHash(req.body?.attemptToken);
    if (!key) {
      res.status(428).json({ message: "Update the kiosk before taking payments: protected checkout is required." }); return;
    }
    try {
      const digest = hash(canonical(req.body));
      const reserved = await deps.store.reserve(key, digest);
      if (!reserved) {
        const row = await deps.store.read(key);
        if (!row) { res.status(404).json({ message: "Checkout code not found. No new payment requested." }); return; }
        if (row.requestHash && row.requestHash !== digest) {
          res.status(409).json({ recoveryRequired: true, message: "The basket changed. Check the original payment." }); return;
        }
        if (row.state === "accepted") { res.json(row.result); return; }
        res.status(202).json({ recoveryRequired: true, state: row.state }); return;
      }
      res.locals.kioskAttemptKey = key;
      res.locals.kioskExternalStarted = false;
      // Persist BEFORE sending the reply. Losing the HTTP connection therefore
      // cannot lose the accepted checkout or permit the handler to execute twice.
      const send = res.json.bind(res);
      res.json = (body: any) => {
        const status = res.statusCode;
        const uncertain = res.locals.kioskExternalStarted && status !== 200;
        const state = status === 200 ? "accepted" : uncertain ? "uncertain" : "rejected";
        void deps.store.update(key, {
          state,
          ...(state === "accepted" ? { result: body } : {}),
        }).then(() => {
          if (uncertain) res.status(202);
          send(uncertain ? { recoveryRequired: true, message: "Payment outcome needs checking. Do not pay again." } : body);
        }).catch(() => {
          deps.warn("Kiosk checkout result could not be saved; recovery remains locked.");
          res.status(503);
          send({ recoveryRequired: true, message: "Payment outcome needs checking. Do not pay again." });
        });
        return res;
      };
      next();
    } catch {
      res.status(503).json({ recoveryRequired: true, message: "Cannot safely submit checkout. Check the existing attempt." });
    }
  };
  const stage = async (res: Response, phase: string) => {
    await deps.store.update(res.locals.kioskAttemptKey, { phase });
    res.locals.kioskExternalStarted = true;
  };
  const bindOrder = async (res: Response, result: any) => {
    await deps.store.update(res.locals.kioskAttemptKey, { phase: "order_saved", result });
  };
  return { guard, stage, bindOrder };
}
