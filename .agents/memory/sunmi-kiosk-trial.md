---
name: Sunmi kiosk trial hardware
description: Owner-provided TS2 hardware facts and the safety boundary for trial acceptance.
---

The owner reports the trial Sunmi TS2 runs Android 9 with a 1920 × 1080 screen.

**Why:** These are facts supplied by the owner, not inferred from generic Sunmi model specifications.

**How to apply:** Preserve this target when preparing the kiosk trial. Physical resolution does not reveal Android display density or logical viewport; confirm those on the device rather than treating desktop browser dimensions as native acceptance.

An isolated checkout simulation does not prove the paired Square/Teya terminal connection.

**Why:** The initial trial excluded live orders/payments and hardware integrations. The owner subsequently approved live menu previews and built-in receipt-printer support, but test checkout must still never charge or create live orders.

**How to apply:** Keep simulated checkout evidence separate from physical-device and provider-sandbox acceptance. Do not close the hardware trial based on browser tests or JavaScript export alone.

Receipt-printer scope includes automatic printing after confirmed payment, explicit reprints and paper/service error messages. A terminal accepting a payment request is not payment confirmation.

**Why:** The owner accepted this receipt-printing scope on 2026-11-30. The existing handoff screen previously appeared before payment; treating that as paid would produce false payment receipts.

**How to apply:** Require server-confirmed payment and authoritative order totals for paid receipts. Clearly label simulated receipts; never auto-retry an uncertain print job. Physical printer acceptance requires a new native APK and a TS2 test.

The owner requested an 18+ badge on alcoholic kiosk products. The badge is a warning, not proof of age or permission to complete an alcohol sale.

**Why:** Alcohol products need to be distinguishable on the self-service menu. Imported catalogue descriptions are not reliable alcohol declarations: regular Baby Guinness and VK Apple products were described as 0% ABV.

**How to apply:** Retain explicit staff age-restriction flags and distinguish clearly named alcohol-free products from regular alcoholic products. Do not remove warnings merely because imported descriptive text says 0% ABV; recipe-specific uncertainties need staff confirmation.

The test kiosk may read the published public menu, but orders, payments, prize redemption and opening-status scenarios must remain simulated.

**Why:** The owner explicitly asked to make the live menu work in the test kiosk on 2026-11-30; this is separate from the live-ordering APK.

**How to apply:** Keep catalogue access read-only and credential-free. Do not use real payment/order routes or real prize redemption to make a catalogue preview work.

Verify the actual rendered kiosk before sharing a browser link; a successful HTML response or kiosk page title is insufficient.

**Why:** The customer app owns the root preview. A second Metro page can return kiosk HTML but load root-relative scripts from the customer app, producing a blank screen.

**How to apply:** Prefer the isolated static trial browser export for simulation, and verify it with a screenshot. Do not infer a kiosk URL from its port or treat a browser preview as live ordering.

Browser trials must use the page's origin for the isolated API, while native trials retain their explicitly configured HTTPS target.

**Why:** Replit's Expo and regular development domains differ. Cross-origin calls from the Expo preview were blocked even though the trial API was healthy, so a welcome-screen screenshot alone missed the broken menu.

**How to apply:** Keep the trial-only API prefix and identity checks; verify opening the menu on the actual shared origin, not just loading the welcome screen.

The internal screenshot capture opens an HTTP localhost origin, which the
kiosk's deliberate HTTPS-only API guard rejects.

**Why:** A capture of the welcome screen can show “Connection lost” even while
the public HTTPS browser trial and its menu are working.

**How to apply:** Verify networking and recovery on the real HTTPS trial link
with browser checks. Do not weaken HTTPS validation to make the internal
screenshot origin pass.

The owner repeatedly specified four products across with a live basket down the
right side and easy removal controls, not a top-of-screen basket shortcut.

**Why:** The requested landscape experience must remain consistent even when
the Sunmi's logical viewport is smaller than its physical screen resolution.

**How to apply:** Preserve the four-column landscape target and persistent
right-hand basket when changing responsive layouts. Distinguish the rebuilt
browser trial from an installed APK before claiming a reported old layout is
fixed on the physical kiosk.

Do not equate Square PICKUP fulfilment with the customer's Collect choice.

**Why:** Square also needs PICKUP for the existing kiosk table-service routing;
changing that provider fulfilment to distinguish customer choices can hide
orders from the till or disrupt the paid-order KDS handoff.

**How to apply:** Preserve the provider routing and carry the customer's
collection/table-service meaning explicitly through the ticket, order note,
receipt and local KDS lifecycle. Keep native Square KDS acceptance separate
from browser and staff-renderer fixture tests.
