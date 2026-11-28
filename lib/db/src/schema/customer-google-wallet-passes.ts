import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { customers } from "./schema";

// The QR reference is encrypted by the API. The object ID is a one-way opaque
// derivative of that reference; customer display data is never stored here.
export const customerGoogleWalletPasses = pgTable("customer_google_wallet_passes", {
  objectId: text("object_id").primaryKey(),
  customerId: integer("customer_id").references(() => customers.id, { onDelete: "set null" }),
  referenceEncrypted: text("reference_encrypted").notNull(),
  contentHash: text("content_hash").notNull().default(""),
  nextCheckAt: timestamp("next_check_at", { withTimezone: true }).notNull().defaultNow(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  failures: integer("failures").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
  uniqueIndex("customer_google_wallet_passes_customer_unique").on(table.customerId),
  index("customer_google_wallet_passes_due_idx").on(table.nextCheckAt),
]);

export type CustomerGoogleWalletPass = typeof customerGoogleWalletPasses.$inferSelect;
