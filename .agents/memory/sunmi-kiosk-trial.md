---
name: Sunmi kiosk trial hardware
description: Owner-provided TS2 hardware facts and the safety boundary for trial acceptance.
---

The owner reports the trial Sunmi TS2 runs Android 9 with a 1920 × 1080 screen.

**Why:** These are facts supplied by the owner, not inferred from generic Sunmi model specifications.

**How to apply:** Preserve this target when preparing the kiosk trial. Physical resolution does not reveal Android display density or logical viewport; confirm those on the device rather than treating desktop browser dimensions as native acceptance.

Member check-in must use the Sunmi hardware scanner, **not a camera**. The owner
confirmed that the scanner types its code into a focused text field.

**Why:** The camera-based flow opened an unwanted camera and crashed on the
Sunmi; the owner corrected the intended hardware input explicitly.

**How to apply:** Use keyboard/HID scanner input for member check-in, retain
server-side eligibility checks and never restore camera capture as a fallback.
Do not add a native scanner service or require another APK without evidence
that the confirmed keyboard-output mode is insufficient.

For transaction association and Rewards scope, see
[Customer QR rollout](customer-qr-rollout.md).

An isolated checkout simulation does not prove the paired Square/Teya terminal connection.

**Why:** The initial trial excluded live orders/payments and hardware integrations. The owner subsequently approved live menu previews and built-in receipt-printer support, but test checkout must still never charge or create live orders.

**How to apply:** Keep simulated checkout evidence separate from physical-device and provider-sandbox acceptance. Do not close the hardware trial based on browser tests or JavaScript export alone.

A cloud compile and correct APK manifest/resources are not native startup
acceptance. Label a package as unverified until its launch has been exercised;
if it closes after the logo, obtain a native crash stack before selecting a
repair or another metered build.

**Why:** A replacement APK passed compilation, version/runtime and native
settings inspection but the owner reported that it would not open on the Sunmi.
Browser and package checks did not expose the startup failure.

**How to apply:** Preserve installed app data and payment-recovery state. Do
not recommend uninstalling or clearing data to mask a launch crash, and do not
treat a suspicious dependency warning as the confirmed cause without evidence.

A compatible OTA can recover a startup-crashing installation without replacing
the APK or clearing its data; one failed retry after restoring delivery does
not establish that another build is necessary.

**Why:** After correcting trial-channel delivery, the owner initially still
reported a crash, then confirmed the installed Sunmi app opened and the requested
layout, options and simulated checkout worked without another APK or data reset.

**How to apply:** Verify native update compatibility and delivery first. Allow
download and another cold launch, then obtain a fresh Android crash report if
failure persists. Keep owner-confirmed startup separate from inferred on-device
update identity and acceptance of checkout or hardware features.

Check a downloadable trial APK's **exact recorded source**, not just its version
or finished-build status, against the current trial API before recommending it.
The owner subsequently requested OTA on the replacement kiosk APK: keep it
trial-channel-only. Older APKs with updates disabled still need replacing once.

**Why:** A previously finished APK was shared after its checkout contract had
become obsolete; the installed app lacked the server's required reservation
token and failed at checkout despite newer source passing local checks.

**How to apply:** Verify the APK includes the current checkout reservation and
recovery flow, and distinguish old binaries from prepared replacement source.
Never remove payment protections to accommodate an obsolete APK or call browser
regression evidence a fix installed on the Sunmi.

**OTA policy:** Use an isolated trial channel and verify its remote branch
mapping before release; never send a production bundle to the trial kiosk.
Do not force reloads during checkout. Require actual native compatibility,
not just a matching runtime string, and keep trial API guards enforced by the
native trial channel as well as the exported environment.

**Why:** The owner requested OTA to avoid repeated installations for compatible
kiosk changes, without changing the simulated-order/payment scope.

**How to apply:** Distinguish enabling OTA in a replacement binary from
publishing an update. Native changes still require a new APK. Existing binaries
that disabled updates cannot acquire OTA support via an update.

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

The owner also requires an immersive full-screen kiosk without the Android
bottom navigation strip during normal use.

**Why:** The installed trial showed Android controls and did not match the
requested self-service kiosk experience.

**How to apply:** Keep full-screen changes kiosk-local. Distinguish hiding
system controls from device-owner lock-task enforcement: no request was made
to disable Android's temporary edge-swipe/system escape controls. Check on the
actual Android device before claiming that native navigation is hidden.

Keep photo-cache warming separate from live product availability and prices;
do not lengthen menu freshness or download the entire catalogue to hide an
initial photo delay.

**Why:** The venue's stock follows KDS changes, while the Sunmi's photo delay
was distinct from loading product names/prices. A variation-rich catalogue can
start many unnecessary off-screen downloads on this hardware.
The owner confirmed that bounded first-screen photo warming and reduced
off-screen rendering made photos load quicker on the Sunmi.

**How to apply:** Use bounded first-screen warming and a limited render window,
retain existing availability refreshes and require physical confirmation of
the speed benefit rather than treating a successful export as performance proof.

Do not equate Square PICKUP fulfilment with the customer's Collect choice.

**Why:** Square also needs PICKUP for the existing kiosk table-service routing;
changing that provider fulfilment to distinguish customer choices can hide
orders from the till or disrupt the paid-order KDS handoff.

**How to apply:** Preserve the provider routing and carry the customer's
collection/table-service meaning explicitly through the ticket, order note,
receipt and local KDS lifecycle. Keep native Square KDS acceptance separate
from browser and staff-renderer fixture tests.
