import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { customers, type Customer } from "@workspace/db/schema";
import { db } from "./storage";
import * as square from "./square";

const flights = new Map<string, Promise<any>>();
export function primaryLoyaltyAccount(accounts: any[]) {
  return accounts.filter(a => a?.id).reduce((best, account) =>
    !best || (account.lifetime_points ?? 0) > (best.lifetime_points ?? 0) ? account : best, null);
}
export async function loyaltySnapshot(customer: Customer, reconcile: () => Promise<{ account: any; reliable: boolean }>) {
  const identity = createHash("sha256").update(JSON.stringify([customer.email.toLowerCase().trim(), customer.phone?.replace(/\s/g, "")])).digest("hex");
  const key = `${customer.id}:${identity}`;
  if (flights.has(key)) return flights.get(key)!;
  const run = async () => {
    const fresh = customer.squareLoyaltyAccountId && customer.loyaltyIdentityVersion === identity &&
      customer.loyaltyReconciledAt && Date.now() - customer.loyaltyReconciledAt.getTime() < 15 * 60_000;
    if (fresh) {
      // Balances are never cached: just the mapping validation is reused.
      const [account, events, rewards] = await Promise.all([
        square.getLoyaltyAccount(customer.squareLoyaltyAccountId!).catch(error => {
          if (error instanceof square.SquareError && error.statusCode === 404) return null;
          throw error;
        }),
        square.searchLoyaltyEvents(customer.squareLoyaltyAccountId!, 15).catch(() => []),
        square.searchIssuedRewards(customer.squareLoyaltyAccountId!).catch(() => []),
      ]);
      if (account?.id) return { account, events, rewards };
    }
    const { account, reliable } = await reconcile();
    if (reliable && account?.id) await db.update(customers).set({
      loyaltyReconciledAt: new Date(), loyaltyIdentityVersion: identity,
    }).where(eq(customers.id, customer.id));
    if (!account) return { account, events: [], rewards: [] };
    const [events, rewards] = await Promise.all([
      square.searchLoyaltyEvents(account.id, 15).catch(() => []),
      square.searchIssuedRewards(account.id).catch(() => []),
    ]);
    return { account, events, rewards };
  };
  const pending = run();
  flights.set(key, pending);
  try { return await pending; } finally { if (flights.get(key) === pending) flights.delete(key); }
}
