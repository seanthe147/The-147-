import test from "node:test";
import assert from "node:assert/strict";
import express, { type Request, type RequestHandler } from "express";
import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { registerGoogleWalletPassHandlers } from "./google-wallet-handlers.ts";
import { readGoogleWalletConfig, readGoogleWalletPassLink } from "./google-wallet-core.ts";

const sessionSecret = "google-wallet-handler-test-secret-only";
const testKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const config = readGoogleWalletConfig("3388000000023195735", JSON.stringify({
  client_email: "handler-test@the147-test.iam.gserviceaccount.com",
  private_key: testKey.export({ type: "pkcs8", format: "pem" }).toString(),
}));

test("authenticated user receives a scoped short link and redirects to Wallet using their own identity", async () => {
  const app = express();
  app.use(express.json());
  const seen: number[] = [];
  const auth: RequestHandler = (req, _res, next) => {
    (req as Request & { customerId?: number }).customerId = 41;
    next();
  };
  registerGoogleWalletPassHandlers(app, auth, {
    config: () => config,
    reference: async customerId => { seen.push(customerId); return "147-handler-reference-123"; },
    details: async () => ({ customerName: "Test Customer", membershipType: "VIP", loyaltyPoints: 5 }),
    service: {
      createSaveUrl: async (customerId, reference) => {
        assert.equal(customerId, 41);
        assert.equal(reference, "147-handler-reference-123");
        return "https://pay.google.com/gp/v/save/signed-test-token";
      },
      reconcile: async () => {},
    },
    secret: () => sessionSecret,
  });
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    const create = await fetch(`${origin}/api/customers/me/google-wallet-pass-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerId: 999 }),
    });
    assert.equal(create.status, 200);
    assert.equal(create.headers.get("cache-control"), "private, no-store, max-age=0");
    const link = await create.json() as { path: string; expiresAt: string };
    const token = new URL(link.path, origin).searchParams.get("token");
    assert.ok(token);
    assert.equal(readGoogleWalletPassLink(token, sessionSecret), 41);
    assert.equal(link.path.includes("customerId"), false);

    const redirect = await fetch(new URL(link.path, origin), { redirect: "manual" });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get("location"), "https://pay.google.com/gp/v/save/signed-test-token");
    assert.equal(redirect.headers.get("referrer-policy"), "no-referrer");
    assert.ok(seen.every(id => id === 41), "Caller-supplied account IDs cannot select another user's pass");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
