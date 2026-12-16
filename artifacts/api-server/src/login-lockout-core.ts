import { createHash } from "node:crypto";

export type LoginLockoutScope = "staff" | "customer";

export const DEFAULT_MAX_LOGIN_ATTEMPTS = 10;
export const DEFAULT_LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;   // 15 minutes

/**
 * Hash the IP with a scope prefix so raw visitor IPs are not stored in plain
 * text in Postgres, while still keying lockouts deterministically across
 * server restarts and autoscale instances.
 */
export function buildLoginLockoutKey(scope: LoginLockoutScope, ip: string): string {
  const normalized = (ip || "unknown").trim().toLowerCase();
  const digest = createHash("sha256").update(`${scope}|${normalized}`).digest("hex").slice(0, 32);
  return `${scope}:${digest}`;
}

export interface LockoutStore {
  get(key: string): Promise<{ attempts: number; windowStartedAt: Date; blockedUntil: Date | null } | null>;
  upsertFailure(key: string, now: Date, maxAttempts: number, lockoutMs: number, windowMs: number): Promise<void>;
  clear(key: string): Promise<void>;
}

export function createLoginLockoutService(
  store: LockoutStore,
  options?: {
    maxAttempts?: number;
    lockoutMs?: number;
    windowMs?: number;
    now?: () => Date;
  },
) {
  const maxAttempts = options?.maxAttempts ?? DEFAULT_MAX_LOGIN_ATTEMPTS;
  const lockoutMs = options?.lockoutMs ?? DEFAULT_LOCKOUT_DURATION_MS;
  const windowMs = options?.windowMs ?? DEFAULT_ATTEMPT_WINDOW_MS;
  const nowFn = options?.now ?? (() => new Date());

  return {
    async check(scope: LoginLockoutScope, ip: string): Promise<{ allowed: boolean; retryAfter?: number }> {
      const key = buildLoginLockoutKey(scope, ip);
      const now = nowFn();
      try {
        const entry = await store.get(key);
        if (!entry) return { allowed: true };
        if (entry.blockedUntil && entry.blockedUntil.getTime() > now.getTime()) {
          return {
            allowed: false,
            retryAfter: Math.max(1, Math.ceil((entry.blockedUntil.getTime() - now.getTime()) / 1000)),
          };
        }
        if (entry.blockedUntil && entry.blockedUntil.getTime() <= now.getTime()) {
          await store.clear(key).catch(() => undefined);
        }
        return { allowed: true };
      } catch (err) {
        console.warn("[LOGIN-LOCKOUT] DB check failed; allowing request:", (err as Error)?.message);
        return { allowed: true };
      }
    },

    async recordFailure(scope: LoginLockoutScope, ip: string): Promise<void> {
      const key = buildLoginLockoutKey(scope, ip);
      try {
        await store.upsertFailure(key, nowFn(), maxAttempts, lockoutMs, windowMs);
      } catch (err) {
        console.warn("[LOGIN-LOCKOUT] DB recordFailure failed:", (err as Error)?.message);
      }
    },

    async clear(scope: LoginLockoutScope, ip: string): Promise<void> {
      const key = buildLoginLockoutKey(scope, ip);
      try {
        await store.clear(key);
      } catch (err) {
        console.warn("[LOGIN-LOCKOUT] DB clear failed:", (err as Error)?.message);
      }
    },
  };
}
