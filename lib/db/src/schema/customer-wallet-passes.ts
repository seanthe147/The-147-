import { bigint, bigserial, index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { customers } from "./schema";

// Tokens and QR references are encrypted by the API. No names or membership snapshots are stored.
export const customerWalletPasses = pgTable("customer_wallet_passes", {
  serial: text("serial").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  referenceEncrypted: text("reference_encrypted").notNull(),
  tokenEncrypted: text("token_encrypted").notNull(),
  contentHash: text("content_hash").notNull().default(""),
  revision: bigserial("revision", { mode: "number" }).notNull(),
  notifiedRevision: bigint("notified_revision", { mode: "number" }).notNull().default(0),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  failures: integer("failures").notNull().default(0),
}, table => [
  uniqueIndex("customer_wallet_passes_customer_unique").on(table.customerId),
  index("customer_wallet_passes_due_idx").on(table.nextCheckAt),
]);
export const insertCustomerWalletPassSchema = createInsertSchema(customerWalletPasses).omit({ revision: true });
export type CustomerWalletPass = typeof customerWalletPasses.$inferSelect;
