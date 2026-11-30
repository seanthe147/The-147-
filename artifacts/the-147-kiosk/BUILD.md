# The 147 Kiosk — builds and Sunmi TS2 trial

Package / bundle ID: `com.the147bradford.kiosk` (unchanged).
Expo project: `b35e28d2-6a2a-4cd2-bb07-f426fb4f31bd`.
[Project dashboard](https://expo.dev/accounts/the-147/projects/the-147-kiosk).

## Current trial status

The owner reports a **Sunmi TS2, Android 9, 1920 × 1080**. The app requests
landscape. Physical pixels are not React Native logical pixels: actual display
density, supported CPU architecture, RAM, installation policy and manufacturer
firmware still require device inspection.

**The isolated server and browser trial work. No trial APK has been built or
installed yet. No actual Square/Teya terminal handoff or payment has been tested.**
No claim of Android 9 native compatibility is made from browser tests or a
successful JavaScript export alone.

## Safe test environment

Development-only managed workflow: **artifacts/api-server: Kiosk Trial**.
It is a separate process from the venue API, with no database access, provider
modules, mail sending or inherited payment credentials. Only anonymous counters
are held in RAM. Never enter real names, phone numbers or payment data.

Use the current workspace development hostname followed by:

| Purpose | Path |
| --- | --- |
| Trial control panel | `/kiosk-trial/` |
| Browser test kiosk | `/kiosk-trial/app/` |
| Explicit trial API base | `/kiosk-trial/api` |
| Trial identity / health | `/kiosk-trial/api/healthz` |

This is **not** the venue's live API at `/api` and **not** a real provider
sandbox integration. The controls simulate Square or Teya responses without
contacting either service. They do not change the venue's terminal configuration.
The trial service has no production build/run definition; it is not a published
test server and requires the workspace/workflow to remain running.

The selected scenario applies to every trial client on this server. Coordinate
testing, and leave it on **Normal checkout** afterwards.

## Live Sunmi kiosk build

The separate `sunmi-live` profile reads the currently published Square menu
from `https://the147bradford.replit.app/api`. Its checkout uses the venue's
live kiosk endpoint and selected Square/Teya terminal configuration; a
successful checkout may create a real Square order and charge the paired
terminal. It is an internal APK, not a store submission, and uses a distinct
Expo update channel from both the customer app and the simulation.

The server already returns the current menu and allows ordering, but checkout
fails closed until the selected payment terminal is enabled and paired. Menu
items/categories marked hidden are omitted. Keep the test APK and this live APK
separate; both use the kiosk package identity, and version code 4 lets the live
build update the version 3 trial install when signing permits. Do not use live
checkout for a test order or connect test card details.

### Scenarios

- Normal checkout for either simulated terminal provider.
- Kitchen closed, bar closed and all ordering paused.
- Terminal unavailable, server failure and a network timeout.
- Single-use prize code `TRIAL147`; reset trial counters to reuse it.
- Synthetic menu with modifiers, Half/Pint variants and a sold-out product.

For a real terminal integration test, first provision a separate approved
provider sandbox and isolated database. Do not point this trial at the live
server, connect a live terminal or use a small live charge as a test.

## Reproduce local checks

From the workspace root:

```sh
pnpm --filter @workspace/api-server run test:kiosk-trial
pnpm --filter @workspace/the-147-kiosk run test:trial
pnpm --filter @workspace/the-147-kiosk run typecheck
```

The **Start Kiosk** workflow runs the existing native development server with
trial mode and the isolated API base. It no longer overrides an explicitly
configured API address with the live `/api` address.

The test web export copies the kiosk into an ignored generated directory and
sets a web-only base path in that copy; it does not modify the native identity
or production web configuration:

```sh
EXPO_PUBLIC_API_BASE_URL="https://$REPLIT_DEV_DOMAIN/kiosk-trial/api" \
  pnpm --filter @workspace/the-147-kiosk run trial:web
```

Restart **artifacts/api-server: Kiosk Trial** if not running, then open the trial
control panel. Generated previews and evidence live under `generated-artifacts/`
and are excluded from Git and publishing.

Browser regression check, using the existing artifact-local Playwright install:

```sh
cd artifacts/api-server
node kiosk-trial/browser-check.mjs
```

This runner blocks unprefixed API requests and uses synthetic inputs only.
See `TRIAL_RESULTS.md` for the current test evidence and hardware-only gaps.

## Prepare an internal Android APK

Use the connected Expo build tooling after explicit approval for the paid build.
Do not run EAS CLI commands or submit the kiosk to Google Play for this trial.

1. Confirm `/kiosk-trial/api/healthz` on the intended development hostname returns
   `mode: kiosk-trial`, `simulated: true`, `livePayments: false`, with header
   `X-Kiosk-Trial: simulation-only`.
2. Configure that exact HTTPS API base as `EXPO_PUBLIC_API_BASE_URL` in the
   **trial** profile's `env` settings (mirrored in both configuration files).
   This URL is public configuration, not a secret. The approved trial profile
   points at this workspace's isolated development service; keep it running.
3. Sync and verify an approved GitHub ref that contains this kiosk source.
   Confirm the connected project uses base directory `artifacts/the-147-kiosk`.
   Workspace changes alone do not update the cloud build source.
4. Request **Android / trial / internal APK / auto-submit false**. The trial
   profile pins Node, pnpm and the documented SDK 54 Java 17 Android image.
   It uses channel `sunmi-trial`, with the existing package identity and the
   supported Ubuntu 24.04 / Java 17 / NDK r27b image (Expo's SDK 54 image).
5. The pre-install guard rejects missing or non-trial API addresses.
   The runtime rejects trial-to-live URL mismatches, checks the simulation
   marker on every response and rechecks server identity before every write.
6. Trial native config disables OTA updates so a later cold launch cannot load
   production JavaScript. Existing non-trial update behavior remains unchanged.
7. After compilation, verify the actual Android image, package, version code,
   API target and OTA-disabled manifest before providing the **APK**, not AAB.
   A JavaScript export is not a compiled/signed APK.

Profile definitions are kept in `eas.json` and mirrored in static `app.json`.
The existing development, preview, production and iOS identity are retained.
Production and iOS release operations are separate from this trial; use the
existing supported publishing flow and obtain the relevant approval.

## Install on the TS2

1. Record Android version, build/firmware, available storage, screen density and
   model/CPU architecture from device settings or read-only device inspection.
2. Confirm the venue's Sunmi administrator/MDM allows sideloading. Menu labels
   vary by firmware; do not disable managed security controls without approval.
3. **The trial has the same package ID as the existing kiosk.** If already
   installed, check signing compatibility first. Installing may replace it;
   uninstalling clears its saved staff PIN. Record the approved rollback APK and
   staff settings before replacing an in-use kiosk.
4. Transfer the approved APK from the verified Expo build page using an approved
   browser/download or USB route. Temporarily permit that installer if allowed.
5. Install, launch **The 147 Kiosk**, and confirm **TEST MODE** is visible.
   No test banner means stop: do not proceed to checkout.
6. Confirm landscape, start menu loading, and run the checklist below.
7. Restore the unknown-app-install permission afterwards. Configure device
   pinning/MDM only with the venue administrator; the in-app PIN does not provide
   Android device-owner lockdown.

## Physical-device acceptance checklist

- [ ] Install and cold launch on the actual Android 9 TS2.
- [ ] Record logical viewport/density; check landscape and 1920 × 1080 panel.
- [ ] All menu/card controls, scrolling, modifiers, Half/Pint choices and cart
      quantity buttons respond accurately to physical touch.
- [ ] Keyboard does not hide name, phone, table or submit controls.
- [ ] Test-only banner remains visible in the menu and checkout modal.
- [ ] Simulated Square and Teya confirmations work without a real terminal prompt.
- [ ] Terminal failure never shows a successful order confirmation.
- [ ] Closed categories and paused ordering behave as expected.
- [ ] Menu retry works after temporary Wi-Fi loss/recovery.
- [ ] After 30 seconds idle, cart/details/modals clear and the attract screen returns.
- [ ] Confirmation returns to attract automatically after 20 seconds; Done works.
- [ ] Staff long-press, incorrect PIN, configured PIN, PIN update/persistence and
      Android back/exit controls work.
- [ ] Relaunch still uses trial configuration and cannot load production OTA code.
- [ ] Device restart/reboot, operating-system screen pinning and rollback APK checked.

If no approved provider sandbox is available, leave the physical payment-terminal
handoff **unverified**, not passed. No printer, payment-reader or Sunmi hardware
SDK integration is included in this trial.
