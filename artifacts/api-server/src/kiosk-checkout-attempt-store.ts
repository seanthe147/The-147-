import { db } from "@workspace/db";
import { kioskCheckoutAttempts as attempts } from "@workspace/db/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { Attempt, AttemptStore } from "./kiosk-checkout-recovery";

export const kioskAttemptStore: AttemptStore = {
  async create(tokenHash) { await db.insert(attempts).values({ tokenHash }); },
  async read(tokenHash) {
    const [row] = await db.select().from(attempts).where(eq(attempts.tokenHash, tokenHash)).limit(1);
    return row as Attempt | undefined;
  },
  async reserve(tokenHash, requestHash) {
    const rows = await db.update(attempts)
      .set({ state: "processing", phase: "validating", requestHash, updatedAt: new Date() })
      .where(and(eq(attempts.tokenHash, tokenHash), eq(attempts.state, "ready"))).returning({ id: attempts.tokenHash });
    return rows.length === 1;
  },
  async update(tokenHash, patch) {
    const rows = await db.update(attempts).set({ ...patch, updatedAt: new Date() })
      .where(eq(attempts.tokenHash, tokenHash)).returning({ id: attempts.tokenHash });
    if (rows.length !== 1) throw new Error("Kiosk attempt disappeared");
  },
  async close(tokenHash) {
    const rows = await db.update(attempts).set({ state: "closed", updatedAt: new Date() })
      .where(and(eq(attempts.tokenHash, tokenHash), inArray(attempts.state, ["ready", "rejected", "closed"])))
      .returning({ id: attempts.tokenHash });
    return rows.length === 1;
  },
};
