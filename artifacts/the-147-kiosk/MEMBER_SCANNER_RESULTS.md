# Sunmi hardware scanner member check-in

## Status: prepared locally, not published or device-accepted

On 7 December 2026 the owner clarified that member check-in must use the
**Sunmi scanner, not a camera**, and confirmed that scanning types the code
into a focused text field. The earlier crash report concerned opening the
unwanted camera. No fresh Android crash stack was supplied, so its exact
native cause remains unconfirmed.

## Prepared change

- Member check-in no longer imports, requests permission for or mounts a camera.
- A focused, masked React Native text input receives keyboard/HID scanner output.
  The on-screen keyboard is suppressed, not the physical scanner.
- Enter submits automatically. CR/LF/tab suffixes delivered in text also submit;
  a **Check scanned code** button supports scanners without an Enter suffix.
- The existing server's 8–64 character member-reference format is preserved,
  including case. Invalid or combined references are not truncated into valid ones.
- Only one reference is accepted per opening, including duplicate Enter/button
  events. Closing/unmounting disables that session; opening again permits a new scan.
- Scanned input is cleared on close/submission, masked and not logged or stored
  persistently. Input is scoped to the member overlay, not other customer fields.
- The existing member lookup, eligibility checks, checkout and trial-only
  simulated code remain unchanged. A scan is not evidence of an active plan.
- No scanner SDK, dependency version, native plugin or Android permission was
  changed. The installed APK's existing camera permission cannot be removed by
  OTA, but this member flow no longer uses it.

The manual `sunmi-trial-member-scanner.yml` workflow targets only Android,
`sunmi-trial`, runtime `1.0.3` / installed build 7. It has no automatic trigger
and performs runtime assertions, typecheck and trial tests before publication.
Preparing this workflow did not run it.

## Verification

- Kiosk typecheck and all **43 trial tests** passed, including seven new scanner
  tests for suffixes, input validation, duplicate/reentrant submission, closed
  sessions and absence of camera imports.
- Android JavaScript export passed for the existing SDK 54 kiosk runtime.
  The manual Android-only update workflow passed schema validation; it was not run.
- The exported Hermes bundle contains the new scanner input/session helpers,
  retains the previous startup/photo fixes and isolated trial API, and does not
  contain `ExpoCameraView`. This is export inspection, not device acceptance.
- Managed kiosk development workflow restarted successfully; browser welcome
  screen remains healthy. That screenshot does not exercise scanner input.
- Real Sunmi input delivery, focus/Enter behaviour, opening without a crash and
  a complete simulated member lookup: **not yet tested** with this change.
- Publication requires separate approval and verified source synchronization;
  retain the previously accepted startup, menu/options, basket, full-screen and
  photo-loading fixes.

## Physical acceptance after an approved trial OTA

1. Cold-launch online to download; close/reopen while idle to activate.
2. Open Member check in: no camera view or permission prompt should appear.
3. Scan a member QR using the Sunmi scanner. Confirm that input arrives only in
   this overlay and one lookup starts, not one per duplicate Enter event.
4. If the scanner does not send Enter, press Check scanned code.
5. In the isolated trial, use the existing simulated member code to verify the
   simulated discount. Do not turn on live lookup/orders/payments for this test.
6. Close/reopen, scan invalid codes and repeat scans; ensure stale input does not
   enter the customer's name or table number and that normal checkout still works.

Teya native SDK work remains paused pending guidance. No native build, cloud
simulator, production update or customer-app change is part of this correction.
