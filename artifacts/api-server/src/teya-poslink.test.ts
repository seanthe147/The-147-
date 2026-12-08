import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import { once } from "node:events";
import * as teya from "./teya.ts";
import { createTeyaReconciler } from "./teya-reconciliation.ts";
import { registerKioskCheckoutRecovery } from "./kiosk-checkout-recovery.ts";

function makeMemoryTokenStore(initial: teya.TeyaTokenRow | null = null): teya.TeyaTokenStore & { row: teya.TeyaTokenRow | null } {
  return {
    row: initial,
    async getTeyaTokens() {
      return this.row;
    },
    async saveTeyaTokens(data) {
      this.row = { ...data };
    },
    async clearTeyaTokens() {
      this.row = null;
    },
  };
}

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const restore = () => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
  try {
    const out = fn();
    if (out && typeof (out as Promise<void>).then === "function") {
      return (out as Promise<void>).finally(restore);
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test("environment selection switches between production (teya.com) and staging (teya.xyz)", async () => {
  await withEnv(
    {
      TEYA_ENVIRONMENT: undefined,
      TEYA_ID_BASE_URL: undefined,
      TEYA_API_BASE_URL: undefined,
      TEYA_REDIRECT_URI: undefined,
      TEYA_CLIENT_ID: "cid",
      TEYA_CLIENT_SECRET: "csec",
    },
    () => {
      const prod = teya.getConfigSummary("https://the147bradford.replit.app");
      assert.equal(prod.environment, "production");
      assert.equal(prod.idBaseUrl, "https://id.teya.com");
      assert.equal(prod.apiBaseUrl, "https://api.teya.com");
      assert.equal(prod.redirectUri, "https://the147bradford.replit.app/api/staff/teya/oauth/callback");
      assert.equal(prod.configured, true);
    },
  );

  await withEnv(
    {
      TEYA_ENVIRONMENT: "staging",
      TEYA_ID_BASE_URL: undefined,
      TEYA_API_BASE_URL: undefined,
      TEYA_REDIRECT_URI: "https://custom.example.com/teya/cb",
      TEYA_CLIENT_ID: "cid",
      TEYA_CLIENT_SECRET: "csec",
    },
    () => {
      const staging = teya.getConfigSummary("https://the147bradford.replit.app");
      assert.equal(staging.environment, "staging");
      assert.equal(staging.idBaseUrl, "https://id.teya.xyz");
      assert.equal(staging.apiBaseUrl, "https://api.teya.xyz");
      assert.equal(staging.redirectUri, "https://custom.example.com/teya/cb");
    },
  );
});

test("OAuth2 PKCE URL, token exchange, single-use refresh serialization, and 401 retry", async (t) => {
  t.after(() => teya.setTeyaRuntimeDepsForTests(null));

  await withEnv(
    {
      TEYA_ENVIRONMENT: "staging",
      TEYA_CLIENT_ID: "test-client-id",
      TEYA_CLIENT_SECRET: "test-client-secret",
      TEYA_SCOPES: undefined,
    },
    async () => {
      const pkce = teya.generatePkcePair();
      const expectedChallenge = createHash("sha256")
        .update(pkce.codeVerifier)
        .digest("base64")
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      assert.equal(pkce.codeChallenge, expectedChallenge);

      const authUrl = new URL(
        teya.buildAuthorizationUrl({
          redirectUri: "https://the147bradford.replit.app/api/staff/teya/oauth/callback",
          state: "nonce.123.sig",
          codeChallenge: pkce.codeChallenge,
        }),
      );
      assert.equal(authUrl.origin, "https://id.teya.xyz");
      assert.equal(authUrl.pathname, "/oauth/v2/oauth-authorize");
      assert.equal(authUrl.searchParams.get("code_challenge"), pkce.codeChallenge);
      assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
      assert.equal(authUrl.searchParams.get("scope"), "poslink stores/id/terminals");

      const store = makeMemoryTokenStore();
      let refreshCalls = 0;
      let storesCalls = 0;

      teya.setTeyaRuntimeDepsForTests({
        tokenStore: store,
        encryptFn: (s) => `enc:${s}`,
        decryptFn: (s) => s.replace(/^enc:/, ""),
        fetchImpl: async (input, init) => {
          const url = String(input);
          if (url === "https://id.teya.xyz/oauth/v2/oauth-token") {
            const body = String(init?.body || "");
            if (body.includes("grant_type=authorization_code")) {
              assert(body.includes(`code_verifier=${encodeURIComponent(pkce.codeVerifier)}`));
              return new Response(
                JSON.stringify({
                  access_token: "acc-1",
                  refresh_token: "ref-1",
                  expires_in: 900,
                  scope: "poslink stores/id/terminals",
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              );
            }
            if (body.includes("grant_type=refresh_token")) {
              refreshCalls++;
              await new Promise((r) => setTimeout(r, 15));
              return new Response(
                JSON.stringify({
                  access_token: `acc-refreshed-${refreshCalls}`,
                  refresh_token: `ref-rotated-${refreshCalls}`,
                  expires_in: 900,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              );
            }
          }
          if (url === "https://api.teya.xyz/poslink/v1/stores") {
            storesCalls++;
            if (storesCalls === 1) {
              return new Response(JSON.stringify({ message: "expired" }), { status: 401 });
            }
            return new Response(
              JSON.stringify({ stores: [{ id: "store-1", name: "The 147 Bradford" }] }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          throw new Error(`Unexpected fetch URL: ${url}`);
        },
      });

      const exchanged = await teya.exchangeAuthorizationCode({
        code: "auth-code-123",
        redirectUri: "https://the147bradford.replit.app/api/staff/teya/oauth/callback",
        codeVerifier: pkce.codeVerifier,
      });
      assert.equal(exchanged.scope, "poslink stores/id/terminals");
      assert.equal(store.row?.accessTokenEnc, "enc:acc-1");
      assert.equal(store.row?.refreshTokenEnc, "enc:ref-1");

      // Simulate expiring token and fire 5 concurrent getAccessToken calls:
      // single-use refresh token MUST only be exchanged ONCE.
      store.row!.expiresAt = new Date(Date.now() + 30_000);
      const tokens = await Promise.all([
        teya.getAccessToken(),
        teya.getAccessToken(),
        teya.getAccessToken(),
        teya.getAccessToken(),
        teya.getAccessToken(),
      ]);
      assert.equal(refreshCalls, 1);
      assert.deepEqual(tokens, [
        "acc-refreshed-1",
        "acc-refreshed-1",
        "acc-refreshed-1",
        "acc-refreshed-1",
        "acc-refreshed-1",
      ]);
      assert.equal(store.row?.refreshTokenEnc, "enc:ref-rotated-1");

      // Simulate 401 on /poslink/v1/stores → refreshes once and succeeds on retry.
      const stores = await teya.listStores();
      assert.equal(storesCalls, 2);
      assert.equal(refreshCalls, 2);
      assert.deepEqual(stores, [{ id: "store-1", name: "The 147 Bradford" }]);
    },
  );
});

test("POSLink v2 terminals, v3 payment request creation, v2 cancel, SSE frame parsing, and one-shot read", async (t) => {
  t.after(() => teya.setTeyaRuntimeDepsForTests(null));

  await withEnv(
    {
      TEYA_ENVIRONMENT: "staging",
      TEYA_CLIENT_ID: "cid",
      TEYA_CLIENT_SECRET: "csec",
    },
    async () => {
      const store = makeMemoryTokenStore({
        accessTokenEnc: "enc:valid-token",
        refreshTokenEnc: "enc:valid-refresh",
        tokenType: "Bearer",
        scope: "poslink stores/id/terminals",
        expiresAt: new Date(Date.now() + 600_000),
      });

      const seenRequests: Array<{ method: string; url: string; body?: any; idem?: string | null }> = [];

      teya.setTeyaRuntimeDepsForTests({
        tokenStore: store,
        encryptFn: (s) => `enc:${s}`,
        decryptFn: (s) => s.replace(/^enc:/, ""),
        fetchImpl: async (input, init) => {
          const url = String(input);
          const method = init?.method || "GET";
          const headers = new Headers(init?.headers);
          seenRequests.push({
            method,
            url,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            idem: headers.get("idempotency-key"),
          });

          if (method === "GET" && url === "https://api.teya.xyz/poslink/v2/stores/store-1/terminals") {
            return new Response(
              JSON.stringify({
                terminals: [
                  {
                    terminal_id: "term-1",
                    terminal_name: "Bar Teya Pro",
                    device_model: "PAX_A77",
                    serial_number: "SN1234",
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }

          if (method === "POST" && url === "https://api.teya.xyz/poslink/v3/payment-requests") {
            return new Response(
              JSON.stringify({ payment_request_id: "pr-uuid-1", status: "NEW" }),
              { status: 201, headers: { "content-type": "application/json" } },
            );
          }

          if (method === "PATCH" && url === "https://api.teya.xyz/poslink/v2/payment-requests/pr-uuid-1") {
            return new Response(
              JSON.stringify({ payment_request_id: "pr-uuid-1", status: "CANCELLING" }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }

          if (method === "GET" && url === "https://api.teya.xyz/poslink/v3/payment-requests/pr-uuid-1") {
            // Split frames across chunk boundaries with mixed CRLF/LF + comment.
            return makeSseResponse([
              ": keepalive\r\nevent: full\r\ndata: {\"payment_request_id\":\"pr-uuid-1\",",
              "\"status\":\"NEW\"}\r\n\r\nevent: diff\ndata: {\"status\":\"IN_PROGRESS\",\"progress_status\":\"WAITING_FOR_CARD_ENTRY\"}\n\n",
              "event: diff\ndata: {\"status\":\"IN_PROGRESS\",\"progress_status\":\"CARD_PRESENTED\"}\n\n",
              "event: full\ndata: {\"payment_request_id\":\"pr-uuid-1\",\"status\":\"SUCCESSFUL\",\"gateway_payment_id\":\"gw-99\",\"transaction_id\":\"tx-77\"}\n\n",
            ]);
          }

          throw new Error(`Unexpected ${method} ${url}`);
        },
      });

      const terminals = await teya.listTerminals("store-1");
      assert.equal(terminals.length, 1);
      assert.equal(terminals[0].id, "term-1");
      assert.equal(terminals[0].name, "Bar Teya Pro");
      assert.equal(terminals[0].deviceModel, "PAX_A77");

      const idemKey = teya.buildIdempotencyKey("kiosk-teya-99");
      assert.equal(idemKey.length, 64);
      const created = await teya.createPaymentRequest({
        storeId: "store-1",
        terminalId: "term-1",
        amountPence: 450,
        merchantReference: "99",
        idempotencyKey: idemKey,
      });
      assert.equal(created.id, "pr-uuid-1");
      assert.equal(created.status, "NEW");

      const createReq = seenRequests.find((r) => r.method === "POST");
      assert.equal(createReq?.idem, idemKey);
      assert.deepEqual(createReq?.body?.requested_amount, { amount: 450, currency: "GBP", tip: 0 });
      assert.equal(createReq?.body?.transaction_type, "SALE");

      const cancelRes = await teya.cancelPaymentRequest("pr-uuid-1");
      assert.deepEqual(cancelRes, { accepted: true, status: "CANCELLING" });

      // Test awaitFinalStatus with progress callbacks
      const progressSeen: Array<string | null> = [];
      const final = await teya.awaitFinalStatus("pr-uuid-1", {
        onProgress: (_status, _raw, progressStatus) => {
          progressSeen.push(progressStatus);
        },
      });
      assert.equal(final.status, "SUCCESSFUL");
      assert.equal(final.gatewayPaymentId, "gw-99");
      assert.equal(final.transactionId, "tx-77");
      assert.deepEqual(progressSeen, [null, "WAITING_FOR_CARD_ENTRY", "CARD_PRESENTED"]);

      // Test one-shot read-only getPaymentRequest on SSE stream
      const snapshot = await teya.getPaymentRequest("pr-uuid-1");
      assert.equal(snapshot.paymentRequestId, "pr-uuid-1");
      assert.equal(snapshot.status, "NEW");
    },
  );
});

test("durable recovery reconciles post-restart kiosk payments read-only, idempotently, and isolates staff test payments", async (t) => {
  const records = new Map<string, any>();
  let orderStatus = "pending";
  let markPaidCalls = 0;
  let cashTenderCalls = 0;
  let rewardsCalls = 0;
  let remoteStatus: any = {
    paymentRequestId: "pr-kiosk-1",
    status: "SUCCESSFUL",
    progressStatus: null,
    statusReason: null,
    gatewayPaymentId: "gw-1",
    transactionId: "tx-1",
    raw: {},
  };

  records.set("pr-kiosk-1", {
    requestId: "pr-kiosk-1",
    kind: "kiosk",
    appOrderId: 101,
    ticketNumber: 7,
    storeId: "store-1",
    terminalId: "term-1",
    amountPence: 850,
    currency: "GBP",
    merchantReference: "101",
    environment: "staging",
    status: "IN_PROGRESS",
    progressStatus: "CARD_PRESENTED",
    statusReason: null,
    gatewayPaymentId: null,
    transactionId: null,
    initiatedBy: null,
    squareTenderPushed: false,
    startedAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
  });

  records.set("pr-staff-test-1", {
    requestId: "pr-staff-test-1",
    kind: "staff_test",
    appOrderId: null,
    ticketNumber: null,
    storeId: "store-1",
    terminalId: "term-1",
    amountPence: 100,
    currency: "GBP",
    merchantReference: "STAFF-TEST-abc",
    environment: "staging",
    status: "NEW",
    progressStatus: null,
    statusReason: null,
    gatewayPaymentId: null,
    transactionId: null,
    initiatedBy: "manager1",
    squareTenderPushed: false,
    startedAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
  });

  const reconciler = createTeyaReconciler({
    getPaymentRequestRecord: async (id) => records.get(id) ?? null,
    getPaymentRequestByAppOrderId: async (orderId) =>
      Array.from(records.values()).find((r) => r.appOrderId === orderId) ?? null,
    updatePaymentRequestRecord: async (id, patch) => {
      const cur = records.get(id);
      if (!cur) return null;
      const next = { ...cur, ...patch, updatedAt: new Date() };
      records.set(id, next);
      return next;
    },
    fetchRemoteStatus: async (id) => ({ ...remoteStatus, paymentRequestId: id }),
    awaitRemoteFinalStatus: async () => {
      throw new Error("SSE dropped");
    },
    getAppOrder: async (id) =>
      id === 101
        ? {
            id: 101,
            status: orderStatus,
            squareOrderId: "sq-order-101",
            totalPence: 850,
            ticketNumber: 7,
            customerName: "Alex",
            tableNote: "Table 3",
            customerId: null,
          }
        : null,
    markAppOrderPaidAtCounter: async () => {
      if (orderStatus !== "pending") return false;
      orderStatus = "paid";
      markPaidCalls++;
      return true;
    },
    logOrderAction: async () => {},
    pushSquareCashTender: async () => {
      cashTenderCalls++;
    },
    accrueKioskOrderRewards: async () => {
      rewardsCalls++;
    },
    shouldPrintReceipt: async () => false,
    printReceipt: async () => true,
  });

  // 1. Staff-only test payment completes SUCCESSFUL → NEVER touches orders, Square, or Rewards.
  const staffRes = await reconciler.reconcileByRequestId("pr-staff-test-1");
  assert.equal(staffRes.payment?.status, "SUCCESSFUL");
  assert.equal(staffRes.orderPaid, false);
  assert.equal(markPaidCalls, 0);
  assert.equal(cashTenderCalls, 0);
  assert.equal(rewardsCalls, 0);

  // 2. Wire into kiosk recovery endpoint: interrupted kiosk checkout reconciles read-only.
  const attemptRows = new Map<string, any>();
  const attemptStore = {
    async create(tokenHash: string) {
      attemptRows.set(tokenHash, {
        tokenHash,
        state: "accepted",
        phase: "order_saved",
        requestHash: "h",
        result: { appOrderId: 101, terminalProvider: "teya", teyaPaymentRequestId: "pr-kiosk-1" },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    },
    async read(k: string) {
      return attemptRows.get(k);
    },
    async reserve() {
      return false;
    },
    async update() {},
    async close() {
      return false;
    },
  };

  const app = express();
  app.use(express.json());
  registerKioskCheckoutRecovery(app, {
    store: attemptStore,
    getOrder: async () => ({ status: orderStatus }),
    reconcileAttempt: async (attempt) => {
      await reconciler.reconcileForKioskOrder(attempt.result.appOrderId, attempt.result.teyaPaymentRequestId);
    },
    limited: () => false,
    warn: () => {},
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());

  const token = "a".repeat(64);
  await attemptStore.create(createHash("sha256").update(token).digest("hex"));

  const rec1: any = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/orders/kiosk-recovery`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ attemptToken: token }),
  }).then((r) => r.json());
  assert.equal(rec1.paymentStatus, "paid");
  assert.equal(markPaidCalls, 1);
  assert.equal(cashTenderCalls, 1);
  assert.equal(rewardsCalls, 1);
  assert.equal(records.get("pr-kiosk-1").squareTenderPushed, true);

  // 3. Repeated recovery / staff recheck is completely idempotent (no second charge or tender).
  const rec2 = await reconciler.reconcileByRequestId("pr-kiosk-1");
  assert.equal(rec2.recheckedRemote, false);
  assert.equal(markPaidCalls, 1);
  assert.equal(cashTenderCalls, 1);
  assert.equal(rewardsCalls, 1);
});

test("terminal-backed pending kiosk orders are excluded from age-only expiry", () => {
  const storageSrc = readFileSync(path.resolve(process.cwd(), "src/storage.ts"), "utf8");
  const idx = storageSrc.indexOf("async expireStaleOrders(");
  assert(idx !== -1, "expireStaleOrders method must exist");
  const body = storageSrc.slice(idx, idx + 700);
  assert(
    body.includes('ne(appOrders.paymentMethod, "counter")'),
    "expireStaleOrders must exclude counter/terminal-backed kiosk orders",
  );
});
