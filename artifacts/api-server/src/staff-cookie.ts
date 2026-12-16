import type { Request, Response } from "express";

export const STAFF_SESSION_COOKIE_NAME = "staff_session_147";
const STAFF_SESSION_MAX_AGE_SEC = 24 * 60 * 60; // 24 hours

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  return process.env.NODE_ENV === "production";
}

export function parseCookieHeader(header: string | undefined, name: string): string | null {
  if (!header) return null;
  const parts = header.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      if (!val) return null;
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

/**
 * Extracts the staff session token from either Authorization: Bearer <token>
 * (native mobile app, CLI, API tests) or the HttpOnly web cookie.
 */
export function extractStaffSessionToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    return { token: token || null, viaCookie: false };
  }
  const cookieToken = parseCookieHeader(req.headers.cookie, STAFF_SESSION_COOKIE_NAME);
  if (cookieToken) {
    return { token: cookieToken, viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

export function setStaffSessionCookie(res: Response, req: Request, token: string, expiresAt: Date): void {
  const parts = [
    `${STAFF_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${STAFF_SESSION_MAX_AGE_SEC}`,
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

export function clearStaffSessionCookie(res: Response, req: Request): void {
  const parts = [
    `${STAFF_SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}
