import { index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { customerWalletPasses } from "./customer-wallet-passes";
import { customerWalletDevices } from "./customer-wallet-devices";

export const customerWalletRegistrations = pgTable("customer_wallet_registrations", {
  deviceHash: text("device_hash").notNull().references(() => customerWalletDevices.deviceHash, { onDelete: "cascade" }),
  serial: text("serial").notNull().references(() => customerWalletPasses.serial, { onDelete: "cascade" }),
}, table => [
  primaryKey({ columns: [table.deviceHash, table.serial] }),
  index("customer_wallet_registrations_pass_idx").on(table.serial),
]);
export const insertCustomerWalletRegistrationSchema = createInsertSchema(customerWalletRegistrations);
export type CustomerWalletRegistration = typeof customerWalletRegistrations.$inferSelect;
