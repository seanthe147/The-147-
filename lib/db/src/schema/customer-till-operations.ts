import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { customers } from "./schema";

/** Durable intent survives crashes. Sent phases are reconciled read-only, never replayed. */
export const customerTillOperations = pgTable("customer_till_operations", {
  customerId: integer("customer_id").primaryKey().references(() => customers.id, { onDelete: "cascade" }),
  reference: text("reference").notNull().unique(),
  squareCustomerId: text("square_customer_id").unique(),
  emailHash: text("email_hash").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  phase: text("phase").notNull().default("reserved"),
});
