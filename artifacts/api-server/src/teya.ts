// ── Teya POSLink integration ─────────────────────────────────────────────────
// Wraps Teya's OAuth2 (Authorization Code + PKCE) + POSLink v1/v2/v3 REST & SSE
// API for kiosk card payments, staff-only terminal tests, read-only payment
// recovery, and optional Teya Pro receipt printing.
//
// Official Teya POSLink API endpoints verified against docs.teya.com & openapi.yaml:
//   Environments:
//     production (default): id.teya.com  / api.teya.com
//     staging:              id.teya.xyz  / api.teya.xyz
//   OAuth2:
//     GET  /oauth/v2/oauth-authorize (PKCE S256)
//     POST /oauth/v2/oauth-token     (Basic auth, single-use refresh tokens)
//   POSLink:
//     GET   /poslink/v1/stores
//     GET   /poslink/v2/stores/{store_id}/terminals
//     POST  /poslink/v3/payment-requests
//     GET   /poslink/v3/payment-requests/{payment-request-id}  (SSE full + diff)
//     PATCH /poslink/v2/payment-requests/{payment-request-id}  ({ status: "CANCELLING" })
//     POST  /poslink/v1/receipt-requests
//
// Env vars / Secrets:
//   TEYA_CLIENT_ID       — OAuth2 client id (Replit Secret)
//   TEYA_CLIENT_SECRET   — OAuth2 client secret (Replit Secret — NEVER log)
//   TEYA_ENVIRONMENT     — "staging" | "production" (default "production")
//   TEYA_REDIRECT_URI    — optional explicit OAuth redirect URI
//   TEYA_SCOPES          — optional space-separated scopes (default "poslink stores/id/terminals")
//   TEYA_ID_BASE_URL     — optional override for OAuth host
//   TEYA_API_BASE_URL    — optional override for POSLink API host

import { encrypt, decrypt } from "./encryption";
import { createHash, randomBytes } from "node:crypto";

export type TeyaEnvironment = "staging" | "production";

export type TeyaTerminalStatus =
  | "NEW"
  | "IN_PROGRESS"
  | "SUCCESSFUL"
  | "FAILED"
  | "CANCELLING"
  | "CANCELLED"
  | "EXPIRED"
  | string;

export const TERMINAL_TEYA_STATUSES = new Set([
  "SUCCESSFUL",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
]);

export function isTerminalTeyaStatus(status: string | null | undefined): boolean {
  return !!status && TERMINAL_TEYA_STATUSES.has(status.toUpperCase());
}

export class TeyaError extends Error {
  statusCode: number;
  body?: any;

  constructor(message: string, statusCode: number, body?: any) {
    super(message);
    this.name = "TeyaError";
    this.statusCode = statusCode;
    this.body = body;
  }
}

export class TeyaNotConfiguredError extends Error {
  constructor() {
    super("Teya is not configured — set TEYA_CLIENT_ID and TEYA_CLIENT_SECRET in workspace secrets");
    this.name = "TeyaNotConfiguredError";
  }
}

export class TeyaNotAuthorizedError extends Error {
  constructor() {
    super("Teya account is not connected — manager must authorise via the staff portal");
    this.name = "TeyaNotAuthorizedError";
  }
}

// ── Testable runtime hooks (default to real fetch + DB storage) ──────────────
export interface TeyaTokenRow {
  accessTokenEnc: string;
  refreshTokenEnc: string;
  tokenType: string;
  scope: string | null;
  expiresAt: Date;
}

export interface TeyaTokenStore {
  getTeyaTokens(): Promise<TeyaTokenRow | null>;
  saveTeyaTokens(data: TeyaTokenRow): Promise<void>;
  clearTeyaTokens(): Promise<void>;
}

interface TeyaRuntimeDeps {
  fetchImpl: typeof fetch;
  tokenStore: TeyaTokenStore;
  encryptFn: (plain: string) => string;
  decryptFn: (enc: string) => string;
}

const unconfiguredTokenStore: TeyaTokenStore = {
  async getTeyaTokens() {
    throw new Error("Teya token store not configured — call configureTeyaTokenStore(storage) at server startup");
  },
  async saveTeyaTokens() {
    throw new Error("Teya token store not configured — call configureTeyaTokenStore(storage) at server startup");
  },
  async clearTeyaTokens() {
    throw new Error("Teya token store not configured — call configureTeyaTokenStore(storage) at server startup");
  },
};

const defaultDeps: TeyaRuntimeDeps = {
  fetchImpl: (...args) => globalThis.fetch(...args),
  tokenStore: unconfiguredTokenStore,
  encryptFn: encrypt,
  decryptFn: decrypt,
};

let runtimeDeps: TeyaRuntimeDeps = { ...defaultDeps };

export function configureTeyaTokenStore(tokenStore: TeyaTokenStore): void {
  defaultDeps.tokenStore = tokenStore;
  runtimeDeps.tokenStore = tokenStore;
}

export function setTeyaRuntimeDepsForTests(overrides: Partial<TeyaRuntimeDeps> | null): void {
  inFlightRefresh = null;
  if (!overrides) {
    runtimeDeps = { ...defaultDeps };
    return;
  }
  runtimeDeps = {
    fetchImpl: overrides.fetchImpl ?? defaultDeps.fetchImpl,
    tokenStore: overrides.tokenStore ?? defaultDeps.tokenStore,
    encryptFn: overrides.encryptFn ?? defaultDeps.encryptFn,
    decryptFn: overrides.decryptFn ?? defaultDeps.decryptFn,
  };
}

// ── Configuration & environment helpers ──────────────────────────────────────
export function getTeyaEnvironment(): TeyaEnvironment {
  const explicit = process.env.TEYA_ENVIRONMENT?.trim().toLowerCase();
  if (explicit === "staging" || explicit === "sandbox" || explicit === "dev") {
    return "staging";
  }
  if (explicit === "production" || explicit === "prod" || explicit === "live") {
    return "production";
  }
  const apiOverride = process.env.TEYA_API_BASE_URL?.trim().toLowerCase() || "";
  const idOverride = process.env.TEYA_ID_BASE_URL?.trim().toLowerCase() || "";
  if (apiOverride.includes(".teya.xyz") || idOverride.includes(".teya.xyz")) {
    return "staging";
  }
  return "production";
}

export function getIdBaseUrl(): string {
  const override = process.env.TEYA_ID_BASE_URL?.trim();
  if (override) return override.replace(/\/+$/, "");
  return getTeyaEnvironment() === "staging" ? "https://id.teya.xyz" : "https://id.teya.com";
}

export function getApiBaseUrl(): string {
  const override = process.env.TEYA_API_BASE_URL?.trim();
  if (override) return override.replace(/\/+$/, "");
  return getTeyaEnvironment() === "staging" ? "https://api.teya.xyz" : "https://api.teya.com";
}

export function getRequestedScopes(): string[] {
  const raw = process.env.TEYA_SCOPES?.trim() || "poslink stores/id/terminals";
  return raw.split(/\s+/).filter(Boolean);
}

export function isConfigured(): boolean {
  return !!(process.env.TEYA_CLIENT_ID?.trim() && process.env.TEYA_CLIENT_SECRET?.trim());
}

function getClientId(): string {
  const v = process.env.TEYA_CLIENT_ID?.trim();
  if (!v) throw new TeyaNotConfiguredError();
  return v;
}

function getClientSecret(): string {
  const v = process.env.TEYA_CLIENT_SECRET?.trim();
  if (!v) throw new TeyaNotConfiguredError();
  return v;
}

export function getRedirectUri(publicOrigin: string): string {
  const explicit = process.env.TEYA_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${publicOrigin.replace(/\/+$/, "")}/api/staff/teya/oauth/callback`;
}

export function getConfigSummary(publicOrigin: string): {
  configured: boolean;
  environment: TeyaEnvironment;
  idBaseUrl: string;
  apiBaseUrl: string;
  redirectUri: string;
  scopes: string[];
} {
  return {
    configured: isConfigured(),
    environment: getTeyaEnvironment(),
    idBaseUrl: getIdBaseUrl(),
    apiBaseUrl: getApiBaseUrl(),
    redirectUri: getRedirectUri(publicOrigin),
    scopes: getRequestedScopes(),
  };
}

// ── PKCE & OAuth2 flow ───────────────────────────────────────────────────────
function base64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64Url(randomBytes(32));
  const codeChallenge = base64Url(createHash("sha256").update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function buildAuthorizationUrl(opts: {
  redirectUri: string;
  state: string;
  codeChallenge?: string;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: getClientId(),
    redirect_uri: opts.redirectUri,
    scope: getRequestedScopes().join(" "),
    state: opts.state,
  });
  if (opts.codeChallenge) {
    params.set("code_challenge", opts.codeChallenge);
    params.set("code_challenge_method", "S256");
  }
  return `${getIdBaseUrl()}/oauth/v2/oauth-authorize?${params.toString()}`;
}

export async function exchangeAuthorizationCode(opts: {
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}): Promise<{ scope: string | null; expiresAt: Date }> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: opts.code,
    redirect_uri: opts.redirectUri,
  });
  if (opts.codeVerifier) {
    body.set("code_verifier", opts.codeVerifier);
  }
  const basic = Buffer.from(`${getClientId()}:${getClientSecret()}`).toString("base64");
  const res = await runtimeDeps.fetchImpl(`${getIdBaseUrl()}/oauth/v2/oauth-token`, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${basic}`,
    },
    body,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new TeyaError(json?.error_description || json?.error || "Token exchange failed", res.status, json);
  }
  return persistTokenResponse(json);
}

// Teya refresh tokens are single-use: every refresh rotates both access and
// refresh tokens and immediately invalidates the old refresh token. Serialize
// concurrent refresh attempts through a single in-flight promise so parallel
// requests never race and invalidate the stored token.
let inFlightRefresh: Promise<string> | null = null;

async function refreshAccessTokenLocked(expectedRefreshTokenPlain?: string): Promise<string> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }
  inFlightRefresh = (async () => {
    const row = await runtimeDeps.tokenStore.getTeyaTokens();
    if (!row) throw new TeyaNotAuthorizedError();
    const refreshTokenPlain = expectedRefreshTokenPlain || runtimeDeps.decryptFn(row.refreshTokenEnc);
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshTokenPlain,
    });
    const basic = Buffer.from(`${getClientId()}:${getClientSecret()}`).toString("base64");
    const res = await runtimeDeps.fetchImpl(`${getIdBaseUrl()}/oauth/v2/oauth-token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${basic}`,
      },
      body,
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) throw new TeyaNotAuthorizedError();
      throw new TeyaError(json?.error_description || json?.error || "Token refresh failed", res.status, json);
    }
    await persistTokenResponse(json);
    return String(json.access_token);
  })();
  try {
    return await inFlightRefresh;
  } finally {
    inFlightRefresh = null;
  }
}

async function persistTokenResponse(json: any): Promise<{ scope: string | null; expiresAt: Date }> {
  const accessToken = json?.access_token as string | undefined;
  const refreshToken = json?.refresh_token as string | undefined;
  const expiresIn = Number(json?.expires_in ?? 900);
  const tokenType = (json?.token_type as string | undefined) || "Bearer";
  const scope = (json?.scope as string | undefined) || null;
  if (!accessToken || !refreshToken) {
    throw new TeyaError("Token response missing access_token or refresh_token", 502, json);
  }
  const expiresAt = new Date(Date.now() + expiresIn * 1000);
  await runtimeDeps.tokenStore.saveTeyaTokens({
    accessTokenEnc: runtimeDeps.encryptFn(accessToken),
    refreshTokenEnc: runtimeDeps.encryptFn(refreshToken),
    tokenType,
    scope,
    expiresAt,
  });
  return { scope, expiresAt };
}

export async function getAccessToken(): Promise<string> {
  if (!isConfigured()) throw new TeyaNotConfiguredError();
  const row = await runtimeDeps.tokenStore.getTeyaTokens();
  if (!row) throw new TeyaNotAuthorizedError();
  // Teya Code Flow access tokens expire in 15 minutes; refresh proactively
  // when within 120 seconds of expiry.
  const safetyMs = 120_000;
  if (row.expiresAt.getTime() - Date.now() < safetyMs) {
    return refreshAccessTokenLocked(runtimeDeps.decryptFn(row.refreshTokenEnc));
  }
  return runtimeDeps.decryptFn(row.accessTokenEnc);
}

export async function disconnect(): Promise<void> {
  inFlightRefresh = null;
  await runtimeDeps.tokenStore.clearTeyaTokens();
}

export async function getConnectionInfo(): Promise<{
  connected: boolean;
  expiresAt: Date | null;
  scope: string | null;
}> {
  const row = await runtimeDeps.tokenStore.getTeyaTokens();
  if (!row) return { connected: false, expiresAt: null, scope: null };
  return { connected: true, expiresAt: row.expiresAt, scope: row.scope ?? null };
}

// ── Generic authed REST helper ───────────────────────────────────────────────
async function teyaRequest(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  opts: { body?: any; idempotencyKey?: string; query?: Record<string, string | undefined> } = {},
): Promise<any> {
  const url = new URL(path.startsWith("http") ? path : `${getApiBaseUrl()}${path}`);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
  }
  const send = async (token: string) => {
    const headers: Record<string, string> = {
      authorization: `Bearer ${token}`,
      accept: "application/json",
    };
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    if (opts.idempotencyKey) headers["idempotency-key"] = opts.idempotencyKey;
    return runtimeDeps.fetchImpl(url, { method, headers, body });
  };
  let token = await getAccessToken();
  let res = await send(token);
  if (res.status === 401) {
    token = await refreshAccessTokenLocked();
    res = await send(token);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  const json = text ? safeJson(text) : null;
  if (!res.ok) {
    throw new TeyaError(
      json?.description || json?.message || json?.error || res.statusText || "Teya request failed",
      res.status,
      json,
    );
  }
  return json;
}

function safeJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// Teya enforces maxLength 64 on Idempotency-Key. SHA-256 hex is exactly 64 chars.
export function buildIdempotencyKey(seed: string): string {
  return createHash("sha256").update(seed).digest("hex");
}

// ── Stores + terminals (POSLink v1 stores, v2 terminals) ─────────────────────
export async function listStores(): Promise<Array<{ id: string; name: string }>> {
  const data = await teyaRequest("GET", "/poslink/v1/stores");
  const items = (data?.stores || data?.items || (Array.isArray(data) ? data : [])) as any[];
  return items
    .map((s) => ({
      id: String(s.id ?? s.store_id ?? ""),
      name: String(s.name ?? s.display_name ?? s.id ?? "Unnamed store"),
    }))
    .filter((s) => s.id);
}

export async function listTerminals(storeId: string): Promise<
  Array<{ id: string; name: string; deviceModel?: string; serialNumber?: string; status?: string }>
> {
  const data = await teyaRequest("GET", `/poslink/v2/stores/${encodeURIComponent(storeId)}/terminals`);
  const items = (data?.terminals || data?.items || (Array.isArray(data) ? data : [])) as any[];
  return items
    .map((t) => ({
      id: String(t.terminal_id ?? t.id ?? ""),
      name: String(t.terminal_name ?? t.name ?? t.display_name ?? t.terminal_id ?? t.id ?? "Unnamed terminal"),
      deviceModel: t.device_model ?? undefined,
      serialNumber: t.serial_number ?? undefined,
      status: t.status ?? undefined,
    }))
    .filter((t) => t.id);
}

// ── Payment requests (POSLink v3 create + SSE, v2 cancel) ────────────────────
export async function createPaymentRequest(opts: {
  storeId: string;
  terminalId: string;
  amountPence: number;
  merchantReference: string;
  eposInstanceId?: string;
  idempotencyKey: string;
}): Promise<{ id: string; status: string; raw: any }> {
  const data = await teyaRequest("POST", "/poslink/v3/payment-requests", {
    idempotencyKey: opts.idempotencyKey.slice(0, 64),
    body: {
      store_id: opts.storeId,
      terminal_id: opts.terminalId,
      requested_amount: {
        amount: Math.round(opts.amountPence),
        currency: "GBP",
        tip: 0,
      },
      transaction_type: "SALE",
      merchant_reference: opts.merchantReference.slice(0, 64),
      epos_instance_id: (opts.eposInstanceId || "the-147-kiosk").slice(0, 64),
    },
  });
  const id = String(data?.payment_request_id ?? data?.id ?? "");
  if (!id) {
    throw new TeyaError("Teya payment request response missing payment_request_id", 502, data);
  }
  return {
    id,
    status: String(data?.status ?? "NEW"),
    raw: data,
  };
}

// Cancels a payment request mid-flight via PATCH /poslink/v2/payment-requests/{id}.
// Per Teya's spec, HTTP 200 means the request moved to CANCELLING — NOT that the
// payment is already cancelled. Callers must continue observing the final state
// (CANCELLED, SUCCESSFUL, or FAILED).
export async function cancelPaymentRequest(id: string): Promise<{
  accepted: boolean;
  status: string | null;
  error?: string;
}> {
  try {
    const data = await teyaRequest("PATCH", `/poslink/v2/payment-requests/${encodeURIComponent(id)}`, {
      body: { status: "CANCELLING" },
    });
    return {
      accepted: true,
      status: data?.status ? String(data.status) : "CANCELLING",
    };
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error(`[TEYA] cancelPaymentRequest(${id}) failed:`, msg);
    return { accepted: false, status: null, error: msg };
  }
}

// ── SSE parser & live status stream (POSLink v3) ─────────────────────────────
export type TeyaStatusEvent = {
  event: "full" | "diff" | string;
  data: any;
};

export function createSseFrameParser(onEvent: (ev: TeyaStatusEvent) => void | Promise<void>) {
  let buffer = "";

  const flushFrame = async (raw: string) => {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of raw.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const idx = line.indexOf(":");
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? "" : line.slice(idx + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") dataLines.push(value);
    }
    if (!dataLines.length) return;
    const dataStr = dataLines.join("\n");
    let parsed: any = dataStr;
    try {
      parsed = JSON.parse(dataStr);
    } catch {
      /* leave as string */
    }
    await onEvent({ event, data: parsed });
  };

  return {
    async push(chunkText: string) {
      buffer += chunkText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      let sepIdx: number;
      while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        if (frame.trim()) await flushFrame(frame);
      }
    },
    async finish() {
      if (buffer.trim()) {
        const rem = buffer;
        buffer = "";
        await flushFrame(rem);
      }
    },
  };
}

export async function streamPaymentStatus(
  id: string,
  onEvent: (ev: TeyaStatusEvent) => void | Promise<void>,
  opts: { signal?: AbortSignal } = {},
): Promise<void> {
  const url = `${getApiBaseUrl()}/poslink/v3/payment-requests/${encodeURIComponent(id)}`;
  const open = async (token: string) =>
    runtimeDeps.fetchImpl(url, {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "text/event-stream",
      },
      signal: opts.signal,
    });

  let token = await getAccessToken();
  let res = await open(token);
  if (res.status === 401) {
    token = await refreshAccessTokenLocked();
    res = await open(token);
  }
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new TeyaError(`SSE stream failed: ${res.status} ${text}`, res.status, text);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = await res.json();
    await onEvent({ event: "full", data: json });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseFrameParser(onEvent);

  try {
    while (true) {
      if (opts.signal?.aborted) {
        await reader.cancel().catch(() => {});
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        if (!opts.signal?.aborted) await parser.finish();
        return;
      }
      await parser.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}

// One-shot read-only snapshot of a payment request's current status.
// Because Teya's v3 endpoint returns an SSE stream (starting immediately with a
// `full` snapshot, or a JSON body in mock/compat servers), we read the first
// snapshot frame and close the stream cleanly without sending any write request.
export async function getPaymentRequest(
  id: string,
  opts: { timeoutMs?: number } = {},
): Promise<{
  paymentRequestId: string;
  status: TeyaTerminalStatus;
  progressStatus: string | null;
  statusReason: string | null;
  gatewayPaymentId: string | null;
  transactionId: string | null;
  raw: any;
}> {
  const ac = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  let snapshot: any = null;

  try {
    await streamPaymentStatus(
      id,
      (ev) => {
        if (snapshot) return;
        if (ev.data && typeof ev.data === "object") {
          snapshot = ev.data;
          ac.abort();
        }
      },
      { signal: ac.signal },
    ).catch((err) => {
      if (snapshot && ac.signal.aborted) return;
      throw err;
    });
  } finally {
    clearTimeout(timer);
  }

  if (!snapshot) {
    throw new TeyaError(`No status snapshot received for payment request ${id}`, 502);
  }

  return {
    paymentRequestId: String(snapshot.payment_request_id ?? snapshot.id ?? id),
    status: String(snapshot.status ?? "NEW"),
    progressStatus: snapshot.progress_status ? String(snapshot.progress_status) : null,
    statusReason: snapshot.status_reason ? String(snapshot.status_reason) : null,
    gatewayPaymentId: snapshot.gateway_payment_id ? String(snapshot.gateway_payment_id) : null,
    transactionId: snapshot.transaction_id ? String(snapshot.transaction_id) : null,
    raw: snapshot,
  };
}

// Subscribes to the v3 SSE stream and resolves once a terminal status
// (SUCCESSFUL / FAILED / CANCELLED / EXPIRED) is observed.
export async function awaitFinalStatus(
  id: string,
  opts: {
    onProgress?: (status: TeyaTerminalStatus, raw: any, progressStatus: string | null) => void | Promise<void>;
    timeoutMs?: number;
  } = {},
): Promise<{
  status: TeyaTerminalStatus;
  progressStatus: string | null;
  statusReason: string | null;
  gatewayPaymentId: string | null;
  transactionId: string | null;
  raw: any;
}> {
  const ac = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 5 * 60_000;
  const t = setTimeout(() => ac.abort(), timeoutMs);
  let settled = false;
  let lastRaw: any = null;

  try {
    return await new Promise((resolve, reject) => {
      streamPaymentStatus(
        id,
        async (ev) => {
          if (settled) return;
          const data = ev.data;
          if (!data || typeof data !== "object") return;
          const status = String(data.status || "");
          const progressStatus = data.progress_status ? String(data.progress_status) : null;
          lastRaw = data;
          if (isTerminalTeyaStatus(status)) {
            settled = true;
            ac.abort();
            resolve({
              status,
              progressStatus,
              statusReason: data.status_reason ? String(data.status_reason) : null,
              gatewayPaymentId: data.gateway_payment_id ? String(data.gateway_payment_id) : null,
              transactionId: data.transaction_id ? String(data.transaction_id) : null,
              raw: data,
            });
            return;
          }
          if (status) {
            await opts.onProgress?.(status, data, progressStatus);
          }
        },
        { signal: ac.signal },
      )
        .then(() => {
          if (!settled) {
            reject(new TeyaError(`SSE stream closed before final status (last: ${lastRaw?.status || "none"})`, 502, lastRaw));
          }
        })
        .catch((err) => {
          if (settled) return;
          reject(err);
        });
    });
  } finally {
    clearTimeout(t);
  }
}

// ── Receipt printing (Teya Pro built-in printer, POSLink v1) ─────────────────
// Per OpenAPI ReceiptCreateRequest + PrintDocument:
// POST /poslink/v1/receipt-requests?store_id=...&terminal_id=...
export async function printReceipt(opts: {
  storeId: string;
  terminalId: string;
  title: string;
  lines: string[];
  idempotencyKey: string;
}): Promise<boolean> {
  try {
    const rows: Array<any> = [
      {
        type: "Items",
        items: [{ type: "Text", text: opts.title.slice(0, 60) }],
      },
      { type: "Divider" },
      ...opts.lines.slice(0, 60).map((line) =>
        line.trim() === ""
          ? { type: "Spacer" }
          : { type: "Items", items: [{ type: "Text", text: String(line).slice(0, 80) }] },
      ),
    ];
    await teyaRequest("POST", "/poslink/v1/receipt-requests", {
      idempotencyKey: opts.idempotencyKey.slice(0, 64),
      query: {
        store_id: opts.storeId,
        terminal_id: opts.terminalId,
      },
      body: {
        store_id: opts.storeId,
        terminal_id: opts.terminalId,
        print_model: { rows },
      },
    });
    return true;
  } catch (err: any) {
    console.warn(`[TEYA] printReceipt failed (non-fatal):`, err?.message || err);
    return false;
  }
}
