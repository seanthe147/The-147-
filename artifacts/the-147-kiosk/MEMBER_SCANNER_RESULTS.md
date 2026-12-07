# Sunmi hardware scanner member check-in

## Status: scanner-only trial OTA published and delivery verified; device acceptance outstanding

The later all-eligible-customer/Rewards change is prepared separately; see
[customer check-in](CUSTOMER_QR_CHECK_IN.md). It is **not included** in the
scanner-only update identified below.

On 7 December 2026 the owner clarified that member check-in must use the
**Sunmi scanner, not a camera**, and confirmed that scanning types the code
into a focused text field. The earlier crash report concerned opening the
unwanted camera. No fresh Android crash stack was supplied, so its exact
native cause remains unconfirmed.

## Published scanner-only scope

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
Preparing this workflow did not run it. The owner subsequently approved one
Android trial OTA, and that single run completed successfully.

## Verified approved publication

- Source branch: `kiosk-trial/member-scanner-2ed91be1`
- Source commit: `b30c3a08ddfa0d31622764e4974057e480e50b99`
- Source tree: `4d72bd18199b0babfb35c7a99a2edaa3ee04fea0`
- Readback verified all **102 release inputs**, including shared API-client
  source. Changes are confined to kiosk code, tests, documentation and its
  manual workflow. Native dependency declarations are unchanged.
- Workflow: `01a250c4-6706-7e69-a404-a6f4a1236480`
- Started 7 December 2026 at **1:49 pm GMT**, from the exact commit above.
- One job, `publish_trial_scanner`, type **UPDATE**, Android only.
- Final status: **SUCCESS**, exact source commit confirmed; no reported errors.
- Published 7 December 2026 at **2:07 pm GMT**.
- Android update: `01a250d4-e58c-7ab5-bf90-b7cb6a069bd1`
- Update group: `2202d157-c1fb-4079-89bc-5accb6ec9631`
- Native `sunmi-trial` channel returned that exact update for runtime `1.0.3`.
- Downloaded the channel's launch asset with its required request headers;
  verified the manifest hash, scanner symbols, retained startup/photo repairs,
  isolated trial API and absence of `ExpoCameraView`.
- Published asset: **3,170,128 bytes**;
  SHA-256 `ec5cb7223cd6282e2700c6c8189c6b0b4edd82aed9e3b198bb485034947b8bd7`.
- The bounded delivery watcher expired before the cloud run completed.
  Subsequent direct checks established successful publication and delivery.
  No duplicate workflow or APK build was started.

## Verification

- Kiosk typecheck and all **43 trial tests** passed, including seven new scanner
  tests for suffixes, input validation, duplicate/reentrant submission, closed
  sessions and absence of camera imports.
- Android JavaScript export passed for the existing SDK 54 kiosk runtime.
  The manual Android-only update workflow passed schema validation before the
  owner-approved run above. Cloud logs also confirm the build-7/runtime
  assertions, successful source check and all **43 tests passing**.
- The exported Hermes bundle contains the new scanner input/session helpers,
  retains the previous startup/photo fixes and isolated trial API, and does not
  contain `ExpoCameraView`. This is export inspection, not device acceptance.
- Managed kiosk development workflow restarted successfully; browser welcome
  screen remains healthy. That screenshot does not exercise scanner input.
- Real Sunmi input delivery, focus/Enter behaviour, opening without a crash and
  a complete simulated member lookup: **not yet tested** with this change.
- Publication approval, source and delivery verification are complete. The
  published source retains the previously accepted startup,
  menu/options, basket, full-screen and photo-loading fixes.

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
