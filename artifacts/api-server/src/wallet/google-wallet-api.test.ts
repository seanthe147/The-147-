import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { GoogleWalletApi } from "./google-wallet-api.ts";
import { GOOGLE_WALLET_API, GOOGLE_WALLET_TOKEN_URL, readGoogleWalletConfig } from "./google-wallet-core.ts";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const config = readGoogleWalletConfig("3388000000023195735", JSON.stringify({
  client_email: "api-test@the147-test.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
}));
const decoded = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

test("Wallet API client gets one scoped token, creates a class and upserts one object", async () => {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const resources = new Set<string>();
  const fetcher: typeof fetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? init.body
      : init.body instanceof URLSearchParams ? init.body.toString() : undefined;
    calls.push({ url, method, body });
    if (url === GOOGLE_WALLET_TOKEN_URL) {
      const form = new URLSearchParams(body);
      const assertion = form.get("assertion")!;
      const [header, claims, signature] = assertion.split(".");
      assert.equal(decoded(claims).scope, "https://www.googleapis.com/auth/wallet_object.issuer");
      assert.equal(verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")), true);
      return new Response(JSON.stringify({ access_token: "fixture-access-token", expires_in: 3600 }), { status: 200 });
    }
    assert.ok(url.startsWith(`${GOOGLE_WALLET_API}/`));
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-access-token");
    const path = url.slice(GOOGLE_WALLET_API.length + 1);
    if (method === "GET") {
      return resources.has(path) ? new Response(JSON.stringify({ reviewStatus: "approved" }), { status: 200 }) : new Response("{}", { status: 404 });
    }
    if (method === "POST") {
      const parsed = JSON.parse(body!);
      const id = typeof parsed.id === "string" ? parsed.id : "loyaltyClass";
      const resource = `${path === "loyaltyClass" ? "loyaltyClass" : "loyaltyObject"}/${encodeURIComponent(id)}`;
      if (resources.has(resource)) return new Response("{}", { status: 409 });
      resources.add(resource);
      return new Response("{}", { status: 200 });
    }
    if (method === "PATCH") return new Response("{}", { status: 200 });
    throw new Error("Unexpected method");
  };
  const api = new GoogleWalletApi(config, fetcher);
  await api.ensureClass(config.issuerId, "https://the147.example/assets/logo-147.png");
  await api.upsertObject({ id: `${config.issuerId}.customer_opaque`, classId: `${config.issuerId}.the147Rewards` });
  await api.upsertObject({ id: `${config.issuerId}.customer_opaque`, classId: `${config.issuerId}.the147Rewards`, state: "ACTIVE" });
  assert.equal(calls.filter(call => call.url === GOOGLE_WALLET_TOKEN_URL).length, 1, "access token is cached");
  assert.ok(calls.some(call => call.method === "POST" && call.url.endsWith("/loyaltyClass")));
  assert.equal(calls.filter(call => call.method === "GET" && call.url.includes("/loyaltyClass/")).length, 2);
  const createdClass = JSON.parse(calls.find(call => call.method === "POST" && call.url.endsWith("/loyaltyClass"))!.body!);
  assert.equal(createdClass.issuerName, "The 147 Bradford");
  assert.equal(createdClass.reviewStatus, "UNDER_REVIEW");
  assert.ok(calls.some(call => call.method === "POST" && call.url.endsWith("/loyaltyObject")));
  assert.ok(calls.some(call => call.method === "PATCH" && call.url.includes("/loyaltyObject/")));
});

test("Wallet object creation waits until Google has approved the shared pass class", async () => {
  const fetcher: typeof fetch = async input => {
    const url = String(input);
    if (url === GOOGLE_WALLET_TOKEN_URL) return new Response(JSON.stringify({ access_token: "fixture-access-token", expires_in: 3600 }), { status: 200 });
    if (url.includes("/loyaltyClass/")) return new Response(JSON.stringify({ reviewStatus: "underReview" }), { status: 200 });
    throw new Error("The object must not be created before class approval");
  };
  const api = new GoogleWalletApi(config, fetcher);
  await assert.rejects(api.ensureClass(config.issuerId, "https://the147.example/assets/logo-147.png"), error => {
    assert.match((error as Error).message, /still reviewing the pass class/);
    return true;
  });
});

test("Wallet API error responses do not expose upstream response bodies", async () => {
  const fetcher: typeof fetch = async input => {
    if (String(input) === GOOGLE_WALLET_TOKEN_URL) {
      return new Response(JSON.stringify({ access_token: "fixture-access-token", expires_in: 3600 }), { status: 200 });
    }
    return new Response("private upstream diagnostic", { status: 403 });
  };
  const api = new GoogleWalletApi(config, fetcher);
  await assert.rejects(api.ensureClass(config.issuerId, "https://the147.example/assets/logo-147.png"), error => {
    assert.equal((error as Error).message.includes("private upstream diagnostic"), false);
    assert.match((error as Error).message, /verify the pass setup/);
    return true;
  });
});
