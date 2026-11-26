import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { membershipSubscriptions as subs, membershipPlans as plans, customers } from "@workspace/db/schema";
import { db } from "./storage";
import { decrypt } from "./encryption";

export async function membershipDirectoryPage(filters: {
  cursor?: number; status?: string; plan?: number; source?: string; q?: string;
}) {
  const source = sql<string>`case
    when ${subs.source} = 'square_pos' then 'till'
    when ${subs.source} = 'complimentary' then 'comp'
    when ${subs.source} = 'square_group_sync' then 'group'
    when ${subs.source} like 'wix%' and coalesce(${subs.squareSubscriptionId}, '') = '' then 'wix'
    when coalesce(${subs.squareSubscriptionId}, '') <> '' or ${subs.source} ~ '^(square|app)(_|$)' then 'card'
    else 'manual' end`;
  const rows = await db.select({ subscription: subs, plan: plans, customer: {
    id: customers.id, name: customers.name, email: customers.email, phone: customers.phone,
  } }).from(subs)
    .leftJoin(plans, eq(plans.id, subs.planId))
    .leftJoin(customers, eq(customers.id, subs.customerId))
    .where(and(
      filters.cursor ? lt(subs.id, filters.cursor) : undefined,
      filters.plan ? eq(subs.planId, filters.plan) : undefined,
      filters.status && filters.status !== "all"
        ? filters.status === "attention" ? inArray(subs.status, ["pending", "pending_payment", "past_due", "frozen"])
          : eq(subs.status, filters.status) : undefined,
      filters.source && filters.source !== "all" ? eq(source, filters.source) : undefined,
    )).orderBy(desc(subs.id)).limit(101);
  const page = rows.slice(0, 100);
  const q = filters.q?.trim().toLowerCase() ?? "";
  const digits = q.replace(/\D/g, "");
  const items = page.map(({ subscription, plan, customer }) => ({
    ...subscription, plan, customer: customer ? {
      ...customer, name: decrypt(customer.name), email: decrypt(customer.email),
      phone: customer.phone ? decrypt(customer.phone) : null,
    } : null,
  })).filter(s => !q || s.customer?.name.toLowerCase().includes(q) ||
    s.customer?.email.toLowerCase().includes(q) ||
    (digits.length >= 3 && s.customer?.phone?.replace(/\D/g, "").includes(digits)));
  // Search remains encrypted: scan bounded candidates on each explicit page.
  // Advancing by the last scanned ID prevents empty match pages hiding later matches.
  return { items, nextCursor: rows.length > 100 ? page[page.length - 1].subscription.id : null };
}
