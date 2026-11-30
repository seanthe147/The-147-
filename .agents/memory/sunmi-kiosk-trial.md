---
name: Sunmi kiosk trial hardware
description: Owner-provided TS2 hardware facts and the safety boundary for trial acceptance.
---

The owner reports the trial Sunmi TS2 runs Android 9 with a 1920 × 1080 screen.

**Why:** These are facts supplied by the owner, not inferred from generic Sunmi model specifications.

**How to apply:** Preserve this target when preparing the kiosk trial. Physical resolution does not reveal Android display density or logical viewport; confirm those on the device rather than treating desktop browser dimensions as native acceptance.

An isolated checkout simulation does not prove the paired Square/Teya terminal connection.

**Why:** The approved trial excludes live customer orders/payments and direct Sunmi reader/printer integration. The owner subsequently requested the live menu in the test kiosk, not live checkout there.

**How to apply:** Keep simulated checkout evidence separate from physical-device and provider-sandbox acceptance. Do not close the hardware trial based on browser tests or JavaScript export alone.

The test kiosk may read the published public menu, but orders, payments, prize redemption and opening-status scenarios must remain simulated.

**Why:** The owner explicitly asked to make the live menu work in the test kiosk on 2026-11-30; this is separate from the live-ordering APK.

**How to apply:** Keep catalogue access read-only and credential-free. Do not use real payment/order routes or real prize redemption to make a catalogue preview work.

Verify the actual rendered kiosk before sharing a browser link; a successful HTML response or kiosk page title is insufficient.

**Why:** The customer app owns the root preview. A second Metro page can return kiosk HTML but load root-relative scripts from the customer app, producing a blank screen.

**How to apply:** Prefer the isolated static trial browser export for simulation, and verify it with a screenshot. Do not infer a kiosk URL from its port or treat a browser preview as live ordering.

Browser trials must use the page's origin for the isolated API, while native trials retain their explicitly configured HTTPS target.

**Why:** Replit's Expo and regular development domains differ. Cross-origin calls from the Expo preview were blocked even though the trial API was healthy, so a welcome-screen screenshot alone missed the broken menu.

**How to apply:** Keep the trial-only API prefix and identity checks; verify opening the menu on the actual shared origin, not just loading the welcome screen.
