import { eq, lt, sql } from "drizzle-orm";
import { loginLockouts } from "@workspace/db/schema";
import { db } from "./storage";
import {
  buildLoginLockoutKey,
  createLoginLockoutService,
  type LockoutStore,
  type LoginLockoutScope,
} from "./login-lockout-core";

export { buildLoginLockoutKey, createLoginLockoutService, type LockoutStore, type LoginLockoutScope };

const pgLockoutStore: LockoutStore = {
  async get(key) {
    const [row] = await db
      .select({
        attempts: loginLockouts.attempts,
        windowStartedAt: loginLockouts.windowStartedAt,
        blockedUntil: loginLockouts.blockedUntil,
      })
      .from(loginLockouts)
      .where(eq(loginLockouts.key, key));
    return row ?? null;
  },
  async upsertFailure(key, now, maxAttempts, lockoutMs, windowMs) {
    const windowCutoff = new Date(now.getTime() - windowMs);
    const lockUntil = new Date(now.getTime() + lockoutMs);
    await db.execute(sql`
      INSERT INTO login_lockouts (key, attempts, window_started_at, blocked_until, updated_at)
      VALUES (
        ${key},
        ${maxAttempts <= 1 ? 0 : 1},
        ${now},
        ${maxAttempts <= 1 ? lockUntil : null},
        ${now}
      )
      ON CONFLICT (key) DO UPDATE SET
        attempts = CASE
          WHEN login_lockouts.blocked_until IS NOT NULL AND login_lockouts.blocked_until > ${now}
            THEN login_lockouts.attempts
          WHEN login_lockouts.window_started_at < ${windowCutoff}
            OR (login_lockouts.blocked_until IS NOT NULL AND login_lockouts.blocked_until <= ${now})
            THEN ${maxAttempts <= 1 ? 0 : 1}
          WHEN login_lockouts.attempts + 1 >= ${maxAttempts}
            THEN 0
          ELSE login_lockouts.attempts + 1
        END,
        window_started_at = CASE
          WHEN login_lockouts.window_started_at < ${windowCutoff}
            OR (login_lockouts.blocked_until IS NOT NULL AND login_lockouts.blocked_until <= ${now})
            THEN ${now}
          ELSE login_lockouts.window_started_at
        END,
        blocked_until = CASE
          WHEN login_lockouts.blocked_until IS NOT NULL AND login_lockouts.blocked_until > ${now}
            THEN login_lockouts.blocked_until
          WHEN login_lockouts.window_started_at < ${windowCutoff}
            OR (login_lockouts.blocked_until IS NOT NULL AND login_lockouts.blocked_until <= ${now})
            THEN ${maxAttempts <= 1 ? lockUntil : null}
          WHEN login_lockouts.attempts + 1 >= ${maxAttempts}
            THEN ${lockUntil}
          ELSE NULL
        END,
        updated_at = ${now}
    `);
  },
  async clear(key) {
    await db.delete(loginLockouts).where(eq(loginLockouts.key, key));
  },
};

export const loginLockout = createLoginLockoutService(pgLockoutStore);

export async function pruneExpiredLoginLockouts(): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  await db.delete(loginLockouts).where(lt(loginLockouts.updatedAt, cutoff));
}
