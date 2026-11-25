import { pgTable, text } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Apple treats the device library identifier as a secret. Store only its hash.
export const customerWalletDevices = pgTable("customer_wallet_devices", {
  deviceHash: text("device_hash").primaryKey(),
  pushTokenEncrypted: text("push_token_encrypted").notNull(),
});
export const insertCustomerWalletDeviceSchema = createInsertSchema(customerWalletDevices);
export type CustomerWalletDevice = typeof customerWalletDevices.$inferSelect;
