/** Only open the server's scoped HTTPS pass download, never an arbitrary returned URL. */
export function resolveWalletPassUrl(path: unknown, base: string): string | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  try {
    const origin = new URL(base);
    const url = new URL(path, origin);
    if (url.protocol !== "https:" || url.origin !== origin.origin || url.pathname !== "/api/wallet/customer-pass") return null;
    if (url.username || url.password || url.hash || url.searchParams.getAll("token").length !== 1) return null;
    if (!/^[A-Za-z0-9_-]{32,512}$/.test(url.searchParams.get("token") ?? "")) return null;
    return url.toString();
  } catch { return null; }
}
