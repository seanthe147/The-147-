import {
  buildGoogleWalletClass, createGoogleWalletAccessAssertion, GOOGLE_WALLET_API,
  GOOGLE_WALLET_TOKEN_URL, GoogleWalletError, type GoogleWalletConfig,
} from "./google-wallet-core";

type Fetcher = typeof fetch;

export class GoogleWalletApi {
  private token: { value: string; expiresAt: number } | undefined;

  constructor(private readonly config: GoogleWalletConfig, private readonly fetcher: Fetcher = fetch) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    let response: Response;
    try {
      const assertion = createGoogleWalletAccessAssertion(this.config);
      response = await this.fetcher(GOOGLE_WALLET_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GoogleWalletError(503, "Google Wallet could not be reached. Your in-app QR code still works.");
    }
    if (!response.ok) throw new GoogleWalletError(503, "Google Wallet authorization needs attention.");
    try {
      const result = await response.json() as { access_token?: unknown; expires_in?: unknown };
      if (typeof result.access_token !== "string" || !result.access_token ||
          typeof result.expires_in !== "number" || result.expires_in < 60) throw new Error();
      this.token = { value: result.access_token, expiresAt: Date.now() + result.expires_in * 1000 };
      return result.access_token;
    } catch {
      throw new GoogleWalletError(503, "Google Wallet authorization needs attention.");
    }
  }

  private async request(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<Response> {
    const token = await this.accessToken();
    try {
      return await this.fetcher(`${GOOGLE_WALLET_API}/${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new GoogleWalletError(503, "Google Wallet could not be reached. Your in-app QR code still works.");
    }
  }

  async ensureClass(issuerId: string, logoUrl: string): Promise<void> {
    const passClass = buildGoogleWalletClass(issuerId, logoUrl);
    const classPath = `loyaltyClass/${encodeURIComponent(passClass.id)}`;
    let existing = await this.request("GET", classPath);
    if (existing.status === 404) {
      const created = await this.request("POST", "loyaltyClass", passClass);
      if (!created.ok && created.status !== 409) {
        throw new GoogleWalletError(503, "Google Wallet could not create the rewards pass setup.");
      }
      existing = await this.request("GET", classPath);
    }
    if (!existing.ok) throw new GoogleWalletError(503, "Google Wallet could not verify the pass setup.");
    let reviewStatus: string | undefined;
    try {
      reviewStatus = (await existing.json() as { reviewStatus?: string }).reviewStatus;
    } catch {
      throw new GoogleWalletError(503, "Google Wallet could not verify the pass setup.");
    }
    if (!["approved", "APPROVED"].includes(reviewStatus ?? "")) {
      throw new GoogleWalletError(503, "Google Wallet is still reviewing the pass class. Your in-app QR code still works.");
    }
  }

  async upsertObject(object: Record<string, unknown>): Promise<void> {
    const id = object.id;
    if (typeof id !== "string") throw new GoogleWalletError(400, "Invalid Google Wallet pass.");
    const path = `loyaltyObject/${encodeURIComponent(id)}`;
    const current = await this.request("GET", path);
    if (current.ok) {
      const updated = await this.request("PATCH", path, object);
      if (!updated.ok) throw new GoogleWalletError(503, "Google Wallet could not update this pass.");
      return;
    }
    if (current.status !== 404) throw new GoogleWalletError(503, "Google Wallet could not verify this pass.");
    const created = await this.request("POST", "loyaltyObject", object);
    if (created.ok) return;
    if (created.status === 409) {
      const updated = await this.request("PATCH", path, object);
      if (updated.ok) return;
    }
    throw new GoogleWalletError(503, "Google Wallet could not prepare this pass.");
  }

  async updateObject(object: Record<string, unknown>): Promise<"updated" | "missing"> {
    const id = object.id;
    if (typeof id !== "string") throw new GoogleWalletError(400, "Invalid Google Wallet pass.");
    const path = `loyaltyObject/${encodeURIComponent(id)}`;
    const response = await this.request("PATCH", path, object);
    if (response.status === 404) return "missing";
    if (!response.ok) throw new GoogleWalletError(503, "Google Wallet could not update this pass.");
    return "updated";
  }
}
