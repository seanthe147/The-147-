import assert from "node:assert/strict";
import test from "node:test";
import { trackKioskEvent } from "./analytics.ts";

test("kiosk analytics is browser-only, optional, isolated and non-blocking", () => {
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const oldMode = process.env.EXPO_PUBLIC_KIOSK_MODE;
  try {
    delete globalThis.window;
    delete globalThis.document;
    assert.doesNotThrow(() => trackKioskEvent("kiosk_session_started"));
    const events = [];
    globalThis.window = { umami: { track: (...args) => events.push(args) } };
    // Native environments must never deliver even if a window shim exists.
    trackKioskEvent("kiosk_session_started");
    assert.equal(events.length, 0);
    globalThis.document = {};
    process.env.EXPO_PUBLIC_KIOSK_MODE = "trial";
    trackKioskEvent("kiosk_member_login_result", { outcome: "verified" });
    assert.deepEqual(events.pop(), ["kiosk_member_login_result", {
      outcome: "verified", surface: "kiosk_web", mode: "trial",
    }]);
    process.env.EXPO_PUBLIC_KIOSK_MODE = "live";
    trackKioskEvent("kiosk_order_accepted", { item_count: 2, terminal_requested: true });
    assert.deepEqual(events.pop(), ["kiosk_order_accepted", {
      item_count: 2, terminal_requested: true, surface: "kiosk_web", mode: "live",
    }]);
    delete globalThis.window.umami;
    assert.doesNotThrow(() => trackKioskEvent("kiosk_session_started"));
    globalThis.window.umami = { track() { throw new Error("blocked"); } };
    assert.doesNotThrow(() => trackKioskEvent("kiosk_session_started"));
  } finally {
    if (oldWindow) Object.defineProperty(globalThis, "window", oldWindow);
    else delete globalThis.window;
    if (oldDocument) Object.defineProperty(globalThis, "document", oldDocument);
    else delete globalThis.document;
    if (oldMode === undefined) delete process.env.EXPO_PUBLIC_KIOSK_MODE;
    else process.env.EXPO_PUBLIC_KIOSK_MODE = oldMode;
  }
});
