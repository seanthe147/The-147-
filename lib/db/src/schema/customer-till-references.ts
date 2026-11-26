import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { customers } from "./schema";

/** Reserved before any Square write; identifiers only, never membership entitlement. */
export const customerTillReferences = pgTable("customer_till_references", {
  customerId: integer("customer_id").primaryKey().references(() => customers.id, { onDelete: "cascade" }),
  squareCustomerId: text("square_customer_id").notNull().unique(),
  reference: text("reference").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const insertCustomerTillReferenceSchema = createInsertSchema(customerTillReferences).omit({ createdAt: true });
export type CustomerTillReference = typeof customerTillReferences.$inferSelect;
export type InsertCustomerTillReference = z.infer<typeof insertCustomerTillReferenceSchema>;
