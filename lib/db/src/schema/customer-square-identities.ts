import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { customers } from "./schema";

/** Shared by enrollment, membership, saved-card and QR creation. No searchable PII. */
export const customerSquareIdentities = pgTable("customer_square_identities", {
  customerId: integer("customer_id").primaryKey().references(() => customers.id, { onDelete: "cascade" }),
  emailHash: text("email_hash").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  creationReference: text("creation_reference"),
  squareCustomerId: text("square_customer_id").unique(),
  phase: text("phase").notNull().default("reserved"),
});
