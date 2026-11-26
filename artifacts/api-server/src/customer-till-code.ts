import type { Express, RequestHandler, Request } from "express";
import { GetCustomerTillCodeResponse } from "@workspace/api-zod";
import { storage } from "./storage";
import { TillCodeError } from "./customer-till-code-core";
import { customerTillAccess } from "./customer-till-access";
import { logger } from "./lib/logger";

export function registerCustomerTillCode(app: Express, auth: RequestHandler) {
  const handle = (provision: boolean): RequestHandler => async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      const id = (req as Request & { customerId?: number }).customerId;
      if (!id) { res.status(401).json({ error: "Sign in required." }); return; }
      const customer = await storage.getCustomerById(id);
      if (!customer) { res.status(401).json({ error: "Sign in required." }); return; }
      if (customer.expiresAt && customer.expiresAt.getTime() <= Date.now()) {
        res.status(403).json({ error: "Your account is no longer available." }); return;
      }
      const result = await customerTillAccess(customer, provision);
      res.json(GetCustomerTillCodeResponse.parse(result));
    } catch (error) {
      const expected = error instanceof TillCodeError;
      if (!expected) logger.warn("Customer till code could not be confirmed");
      res.status(expected ? error.status : 503).json({
        error: expected ? error.message : "Unable to check Square right now. Please try again shortly.",
      });
    }
  };
  app.get("/api/customers/me/till-code", auth, handle(false));
  app.post("/api/customers/me/till-code", auth, handle(true));
}
