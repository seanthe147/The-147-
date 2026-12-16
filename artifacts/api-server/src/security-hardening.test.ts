import test from "node:test";
import assert from "node:assert/strict";
import type { Request, Response } from "express";
import {
  buildLoginLockoutKey,
  createLoginLockoutService,
  type LockoutStore,
} from "./login-lockout-core.ts";
import {
  clearStaffSessionCookie,
  extractStaffSessionToken,
  parseCookieHeader,
  setStaffSessionCookie,
  STAFF_SESSION_COOKIE_NAME,
} from "./staff-cookie.ts";

function createMemoryLockoutStore(): LockoutStore {
  const rows = new Map<string, { attempts: number; windowStartedAt: Date; blockedUntil: Date | null }>();
  return {
    async get(key) {
      return rows.get(key) ?? null;
    },
    async upsertFailure(key, now, maxAttempts, lockoutMs, windowMs) {
      const existing = rows.get(key);
      const windowCutoff = now.getTime() - windowMs;
      if (existing && existing.blockedUntil && existing.blockedUntil.getTime() > now.getTime()) {
        return;
      }
      const resetWindow = !existing
        || existing.windowStartedAt.getTime() < windowCutoff
        || (existing.blockedUntil && existing.blockedUntil.getTime() <= now.getTime());
      const nextAttempts = resetWindow ? 1 : existing.attempts + 1;
      if (nextAttempts >= maxAttempts) {
        rows.set(key, {
          attempts: 0,
          windowStartedAt: resetWindow ? now : existing.windowStartedAt,
          blockedUntil: new Date(now.getTime() + lockoutMs),
        });
      } else {
        rows.set(key, {
          attempts: nextAttempts,
          windowStartedAt: resetWindow ? now : existing.windowStartedAt,
          blockedUntil: null,
        });
      }
    },
    async clear(key) {
      rows.delete(key);
    },
  };
}

test("login lockout hashes IPs, isolates scopes, and survives simulated server restarts", async () => {
  const keyStaff = buildLoginLockoutKey("staff", "203.0.113.42");
  const keyCust = buildLoginLockoutKey("customer", "203.0.113.42");
  assert.equal(keyStaff.includes("203.0.113.42"), false, "raw IP must not appear in key");
  assert.notEqual(keyStaff, keyCust, "staff and customer lockouts must be isolated");

  let now = 1_800_000_000_000;
  const sharedStore = createMemoryLockoutStore();
  const instanceA = createLoginLockoutService(sharedStore, {
    maxAttempts: 3,
    lockoutMs: 60_000,
    windowMs: 60_000,
    now: () => new Date(now),
  });
  const instanceB = createLoginLockoutService(sharedStore, {
    maxAttempts: 3,
    lockoutMs: 60_000,
    windowMs: 60_000,
    now: () => new Date(now),
  });

  await instanceA.recordFailure("staff", "203.0.113.42");
  await instanceB.recordFailure("staff", "203.0.113.42");
  assert.equal((await instanceA.check("staff", "203.0.113.42")).allowed, true);

  await instanceA.recordFailure("staff", "203.0.113.42");
  // New instance (simulating restart or second autoscale replica) sees the block!
  const blocked = await instanceB.check("staff", "203.0.113.42");
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfter, 60);

  // Customer scope on the same IP is unaffected.
  assert.equal((await instanceB.check("customer", "203.0.113.42")).allowed, true);

  // After lockout expires, access resumes.
  now += 61_000;
  assert.equal((await instanceB.check("staff", "203.0.113.42")).allowed, true);
});

test("staff-cookie parses HttpOnly cookies, prefers Bearer for mobile, and sets Secure/HttpOnly/SameSite=Strict", () => {
  assert.equal(parseCookieHeader(`foo=1; ${STAFF_SESSION_COOKIE_NAME}=abc123; bar=2`, STAFF_SESSION_COOKIE_NAME), "abc123");
  assert.equal(parseCookieHeader("foo=1; bar=2", STAFF_SESSION_COOKIE_NAME), null);

  const bearerReq = {
    headers: {
      authorization: "Bearer mobile-token-value",
      cookie: `${STAFF_SESSION_COOKIE_NAME}=cookie-token-value`,
    },
  } as unknown as Request;
  assert.deepEqual(extractStaffSessionToken(bearerReq), { token: "mobile-token-value", viaCookie: false });

  const cookieReq = {
    headers: {
      cookie: `${STAFF_SESSION_COOKIE_NAME}=cookie-token-value`,
      "x-forwarded-proto": "https",
    },
    secure: false,
  } as unknown as Request;
  assert.deepEqual(extractStaffSessionToken(cookieReq), { token: "cookie-token-value", viaCookie: true });

  const setHeaders: string[] = [];
  const res = {
    append(_name: string, value: string) {
      setHeaders.push(value);
    },
  } as unknown as Response;

  setStaffSessionCookie(res, cookieReq, "tok123", new Date("2026-12-17T00:00:00Z"));
  assert.match(setHeaders[0], /staff_session_147=tok123/);
  assert.match(setHeaders[0], /HttpOnly/);
  assert.match(setHeaders[0], /SameSite=Strict/);
  assert.match(setHeaders[0], /Secure/);

  clearStaffSessionCookie(res, cookieReq);
  assert.match(setHeaders[1], /staff_session_147=;/);
  assert.match(setHeaders[1], /Max-Age=0/);
  assert.match(setHeaders[1], /HttpOnly/);
});
