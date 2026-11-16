import { createHash } from "node:crypto";

interface CustomerIdentity {
  id: number;
  phone: string | null;
  email: string;
  squareLoyaltyAccountId: string | null;
}

interface Dependencies {
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  setSquareLoyaltyAccountId(id: number, accountId: string | null): Promise<void>;
  getLoyaltyAccount(id: string): Promise<any>;
  searchLoyaltyAccount(phone: string): Promise<any>;
  searchSquareCustomerByEmail(email: string): Promise<any>;
  searchLoyaltyAccountByCustomerId(id: string): Promise<any>;
  searchLoyaltyEvents(id: string, limit: number): Promise<any[]>;
  searchIssuedRewards(id: string): Promise<any[]>;
}

const RECONCILE_TTL = 10 * 60_000;
const reconciliations = new Map<string, Promise<any>>();

async function retrieveAccount(deps: Dependencies, id: string) {
  try {
    return await deps.getLoyaltyAccount(id);
  } catch (error: any) {
    // Deleted/stale IDs are a definitive miss, unlike timeout/auth/provider errors.
    if (error?.statusCode === 404 || error?.code === "NOT_FOUND") return null;
    throw error;
  }
}

/** Freshness is persisted separately from balance: never cache a points balance.
 * The identity digest avoids storing plaintext contact details in settings. */
export async function readLoyalty(
  customer: CustomerIdentity,
  deps: Dependencies,
  forceReconcile = false,
): Promise<{ account: any; events: any[]; rewards: any[] }> {
  const identity = createHash("sha256")
    .update(JSON.stringify([customer.phone?.replace(/\s/g, ""), customer.email]))
    .digest("hex");
  const key = `loyalty.reconciled.${customer.id}`;
  let marker: { identity?: string; accountId?: string; at?: number } = {};
  const storedMarker = await deps.getSetting(key);
  try { marker = JSON.parse(storedMarker || "{}") ?? {}; } catch { /* reconcile malformed metadata */ }

  const details = async (id: string) => Promise.all([
    deps.searchLoyaltyEvents(id, 15).catch(() => []),
    deps.searchIssuedRewards(id).catch(() => []),
  ]);
  if (!forceReconcile && customer.squareLoyaltyAccountId &&
      marker.identity === identity && marker.accountId === customer.squareLoyaltyAccountId &&
      typeof marker.at === "number" && Date.now() >= marker.at && Date.now() - marker.at < RECONCILE_TTL) {
    const [account, [events, rewards]] = await Promise.all([
      retrieveAccount(deps, customer.squareLoyaltyAccountId),
      details(customer.squareLoyaltyAccountId),
    ]);
    if (account) return { account, events, rewards };
    // Definitively missing cached account: reconcile immediately, not next TTL.
  }

  const flightKey = `${customer.id}:${identity}:${customer.squareLoyaltyAccountId ?? ""}`;
  let pending = reconciliations.get(flightKey);
  if (!pending) {
    pending = reconcile(customer, deps, key, identity).finally(() => {
      if (reconciliations.get(flightKey) === pending) reconciliations.delete(flightKey);
    });
    reconciliations.set(flightKey, pending);
  }
  const account = await pending;
  if (!account) return { account: null, events: [], rewards: [] };
  const [events, rewards] = await details(account.id);
  // Callers may adjust the birthday balance; don't share mutable account objects.
  return { account: { ...account }, events, rewards };
}

async function reconcile(customer: CustomerIdentity, deps: Dependencies, key: string, identity: string) {
  const results = await Promise.allSettled([
    customer.squareLoyaltyAccountId ? retrieveAccount(deps, customer.squareLoyaltyAccountId) : Promise.resolve(null),
    customer.email ? deps.searchSquareCustomerByEmail(customer.email)
      .then(found => found?.id ? deps.searchLoyaltyAccountByCustomerId(found.id) : null) : Promise.resolve(null),
    customer.phone ? deps.searchLoyaltyAccount(customer.phone) : Promise.resolve(null),
  ]);
  const failed = results.some(result => result.status === "rejected");
  const candidates = new Map<string, any>();
  for (const result of results) {
    if (result.status === "fulfilled" && result.value?.id) candidates.set(result.value.id, result.value);
  }
  let account: any = null;
  for (const candidate of candidates.values()) {
    if (!account || (candidate.lifetime_points ?? 0) > (account.lifetime_points ?? 0)) account = candidate;
  }
  // Unknown is not "not found": keep known mappings and retry after failures.
  if (!account && failed) throw new Error("Loyalty account lookup temporarily unavailable");
  if (customer.squareLoyaltyAccountId && results[0].status === "rejected") {
    throw new Error("Loyalty account lookup temporarily unavailable");
  }
  if (!failed && account?.id && account.id !== customer.squareLoyaltyAccountId) {
    await deps.setSquareLoyaltyAccountId(customer.id, account.id);
  } else if (!account && customer.squareLoyaltyAccountId) {
    await deps.setSquareLoyaltyAccountId(customer.id, null);
  }
  if (!failed && account) {
    await deps.setSetting(key, JSON.stringify({ identity, accountId: account.id, at: Date.now() }));
  }
  return account;
}
