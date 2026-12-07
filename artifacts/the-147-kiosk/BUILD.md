# The 147 Kiosk — builds and Sunmi TS2 trial

**Member check-in correction, published on 7 December 2026:** the owner
requires the Sunmi scanner, not a camera, and confirmed keyboard-output mode.
The member screen receives scanner input without launching a camera. The owner
approved one Android trial OTA. Its run succeeded and the trial channel's
actual Android bundle was verified; Sunmi acceptance is still outstanding. See
[hardware scanner results](MEMBER_SCANNER_RESULTS.md).

**Expanded customer check-in, prepared separately:** all eligible QR holders
(active members or enrolled Rewards customers) can be linked to the local and
Square order without requiring a positive member discount. Eligible points
follow confirmed payment and Square's completed-order programme rules.
The isolated trial uses fixed simulated customers, never real customer lookup
or points. This expanded change has not been published as an OTA or deployed
to production. See [customer check-in](CUSTOMER_QR_CHECK_IN.md).

**Build-7 launch failure reported on 5 December 2026:** the owner installed the
replacement and reports that it closes after the logo. Its successful compile
and package checks did not prove startup. The original embedded APK bundle is
not a working offline download. The supplied Android crash log and exact cloud source
identify a missing shared API-client export used by the welcome screen. The
corrected Android JavaScript bundle was published as an approved trial-only OTA,
and native channel delivery was verified after the owner corrected its mapping
on 7 December. The owner subsequently confirmed startup, product options,
the right-hand basket, hidden Android bottom bar and simulated checkout.
A separately approved Android-only menu-preloading OTA was published on
7 December, with native channel delivery and actual bundle integrity verified.
The owner previously reported product photos taking about 20 seconds. The subsequent
bounded photo-preloading/render-window OTA published successfully at 1:22 pm GMT
on 7 December. Cloud checks, native channel delivery and the actual Android
asset are verified. The owner confirmed on 7 December that photos now load
quicker on the Sunmi; no new timed measurement was supplied.
Preserve installed app
data. See [OTA repair results](OTA_REPAIR_RESULTS.md).

### Verify shared source before requesting another release

`pnpm --filter @workspace/the-147-kiosk run check:release-inputs` emits the kiosk's
Git blob hashes, including transitive workspace source, install manifests and
patches. To check a release ref, save its complete recursive GitHub Git-tree
response and run:

```sh
node artifacts/the-147-kiosk/scripts/check-release-inputs.mjs path/to/remote-tree.json
```

Any missing/different input or truncated tree fails the check. In particular,
include `lib/api-client-react`'s generated API and schema files when preparing
the cloud ref. Matching only the kiosk directory and dependency manifests is
insufficient. Run the kiosk typecheck against the **actual release source**;
Metro/Hermes can bundle a call to a missing export without rejecting it.
The cloud post-install hook now checks types before native compilation too.

## Installed trial errors — replacement APK required

**Do not use the old version 1.0.2 / code 6 trial APK for current checkout.**
Its verified source submits checkout without the token now required by the
trial server. The server must continue rejecting that request; do not remove
the protection or redirect the APK to live checkout.

The verified replacement APK is **1.0.3 / Android code 7 / runtime 1.0.3**,
with the existing protected checkout provider and bounded native options
windows. It finished compiling on 5 December 2026; the download and package
checks are recorded in [REPLACEMENT_APK.md](./REPLACEMENT_APK.md). On the owner's request, this
replacement enables OTA checks on the isolated `sunmi-trial` channel.
The older installed APK still has OTA disabled and must be replaced once.
Opening-options crash resolution still requires native/device evidence.

The same replacement source also includes the owner's full-screen/basket request:
- Kiosk-local SDK-54 `expo-navigation-bar` configuration starts with navigation
  hidden and transient swipe behavior. The root reapplies hidden visibility
  after app resume and keyboard dismissal; listener cleanup is explicit.
- Status remains hidden using the existing kiosk status-bar component.
- Landscape logical widths of 640px and above use a persistent right-hand
  basket and four products across. This includes 960 × 540 and 800 × 480
  density-scaled landscape displays, not just 1920 × 1080 physical panels.
- Basket quantity and removal targets remain reachable at narrow side widths.

This is immersive full-screen mode, **not device-owner/lock-task mode**. Android
may temporarily reveal controls after an edge swipe or while using system UI.
Hiding the physical Sunmi navigation strip, returning from the keyboard and
returning from another app still require installation/device acceptance. A web
screenshot cannot verify Android system-bar visibility.

## Teya Android SDK staging integration

The proposed native POSLink staging connection/payment flow is **blocked at the
compatibility gate**, not enabled. See [TEYA_STAGING.md](./TEYA_STAGING.md) for
the pinned SDK's actual binary requirements, kiosk baseline, conflicting
published toolchain guidance, reproducible inspection and unperformed native/
mock/device checks. Existing simulated checkout and server payments are unchanged.

Package / bundle ID: `com.the147bradford.kiosk` (unchanged).
Expo project: `b35e28d2-6a2a-4cd2-bb07-f426fb4f31bd`.
[Project dashboard](https://expo.dev/accounts/the-147/projects/the-147-kiosk).

## Current trial status

The owner reports a **Sunmi TS2, Android 9, 1920 × 1080**. The app requests
landscape. Physical pixels are not React Native logical pixels: actual display
density, supported CPU architecture, RAM, installation policy and manufacturer
firmware still require device inspection.

**The isolated server and browser trial work. Earlier trial APKs were built;
the owner reported options, checkout and one crash issue on code 6. No replacement
code-7 APK or actual Square/Teya terminal payment has been tested.**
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

## Shared opening hours

Managers can update the shared weekly schedule in **Staff portal → Kiosk Control**.
The three grouped fields are also the existing Site-wide website hours, so edits
are shared with the customer app and kiosk. Both apps refresh the public schedule
at least once per minute; the customer home/about screens and the kiosk welcome
screen read from `/api/opening-hours`.

The isolated browser trial reads the workspace API's public opening-hours route,
without credentials. The live kiosk and customer app read their configured
API's manager-edited schedule; test checkout remains isolated. Displayed venue
hours are informational: kitchen/bar ordering schedules remain separate.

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
separate; both use the kiosk package identity, and version code 5 lets the printer-enabled live
build update the version 3 trial install when signing permits. Do not use live
checkout for a test order or connect test card details.

## Built-in Sunmi receipt printer

The printer-test build was queued from **1.0.1 / Android version code 5**,
runtime **1.0.1**, before member QR scanning was added. It includes printer
support and 18+ product badges, but not the scanner or camera permission.

The current source is **1.0.3 / Android version code 7**, runtime **1.0.3**.
It requires a separate native APK for these trial fixes; an OTA update, Expo Go,
the previous APK, or a browser cannot add access to the built-in printer or camera.
The app uses Sunmi's
`com.sunmi:printerlibrary:1.0.24` service library, registered by the local
`withSunmiPrinter` Expo config plugin. No Bluetooth pairing or printer
credentials are required. Unsupported devices show an explicit message.

### Payment and receipt safety

- A terminal handoff is not payment. The kiosk waits for a private,
  order-scoped receipt response from `/api/orders/kiosk-receipt`.
- The checkout response supplies a random 256-bit receipt token. Reads require
  the matching kiosk order and token and expire after two hours. Tokens remain
  in the current customer session, never in a URL or a printed receipt.
- Only paid lifecycle states return a receipt. Prices, modifiers and the total
  come from the stored Square order, not the kiosk's client-provided cart.
  Provider failure prevents a paid receipt, never fabricates one.
- The screen checks for payment for up to three minutes, then asks for staff
  assistance without placing another order. It offers a further status check.
- Android automatically prints after confirmed payment. A non-sensitive
  last-attempt reference is saved before submitting to the printer. A lost
  callback or app restart never triggers an automatic duplicate.
- Reprints are available on the current receipt screen and labelled **COPY**.
  Receipt details are cleared when that customer session ends; there is no
  unauthenticated historical-order search.
- Paper-out, open-cover, overheating, service errors and unconfirmed/partial
  printing do not change the payment state. Check for a receipt before reprinting.
- The browser offers a receipt preview but cannot drive the built-in printer.
  Trial receipts say **TEST RECEIPT / NOT A PAYMENT RECEIPT** and require an
  explicit print action on a printer-enabled Android trial.
- Receipt time uses Europe/London and UK date/12-hour time formats.
  Receipts are not VAT invoices and do not invent VAT rates.

### Rollout and verification

1. Publish the API changes before using receipt-enabled live checkout. Older
   APIs lack the new receipt token/endpoint; the app fails explicitly rather
   than claiming a receipt is paid.
2. Obtain separate approval for a new paid APK build from this source; do not
   reuse approval for an earlier APK. Keep automatic store submission off.
3. Install the new APK on the TS2. Android configuration checks are available
   with `pnpm --filter @workspace/the-147-kiosk run check:printer-native`;
   this generates native output in ignored build files and checks registration,
   service visibility and Gradle dependency. It does not compile an APK.
4. In the isolated trial, use invented customer details, open **View receipt**,
   then **Print test receipt**. Confirm readable pound signs, item variants and
   modifiers, totals, paper feed and the prominent test-only warning.
5. Test paper-out, cover-open, a service disconnect, and a labelled reprint.
   Restore the paper/cover before reprinting; inspect for partial output first.
6. With owner authorisation, conduct a real terminal payment. Verify no receipt
   is printed while pending or after cancellation; one original prints only
   after confirmation, and a requested second print is marked COPY.
7. Check layout on the actual TS2's logical display size. Hardware, physical
   printing and native APK compilation remain unverified until those checks run.

The renderer uses a 384-pixel-wide monochrome receipt bitmap compatible with
58mm and 80mm mechanisms and feeds paper after printing. It does not open the
cash drawer or assume an automatic cutter.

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

To verify the live-menu trial's simulated member QR flow, run:

```sh
cd artifacts/api-server
node kiosk-trial/member-qr-browser-check.mjs
```

This test reads a live menu but uses only the isolated simulated checkout route.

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
6. Trial native config enables OTA checks only on `sunmi-trial`, with runtime
   `1.0.3`, embedded/offline fallback and zero launch wait. Downloads are checked
   at launch and can apply on a later cold launch; there is no JS-driven forced
   reload during an order. Existing non-trial update behavior remains unchanged.
   Before building/publishing any trial update, verify the remote `sunmi-trial`
   channel maps only to its intended trial branch. Native delivery of the
   approved runtime `1.0.3` repair was verified on 7 December 2026; recheck the
   mapping for future releases.
   A trial-channel native binary also enforces trial API validation even if
   an OTA is mistakenly exported with missing/live JS mode configuration.
   Such an update with a live API target fails closed; it cannot use the
   protected server routes as a live kiosk.
7. After compilation, verify the actual Android image, package, version code,
   API target, update project/runtime, enabled launch checks and trial-only
   request header in the manifest before providing the **APK**, not AAB.
   A JavaScript export is not a compiled/signed APK.

Enabling OTA does **not** publish an update or create/change a remote channel.
Future exports must retain explicit trial mode, the isolated trial API target,
the supported native dependencies and the matching runtime. Native-module,
SDK, permissions, printer, system-bar plugin and Teya SDK changes require a new
APK and a new compatible runtime boundary; never reuse the runtime merely to
force such changes onto older native builds. Normal compatible JS/assets can
use OTA after a separately authorised, trial-only release. Keep durable checkout
recovery intact across restarts and never force a reload during checkout.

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
- [ ] Camera permission appears only after Scan QR; no microphone or storage
      permission is requested.
- [ ] Active member QR shows a verified discount before checkout; expired,
      invalid and non-member codes are denied.
- [ ] Non-members can check out without scanning; no member identifier is
      stored in kiosk local storage.
- [ ] Trial-only member code applies a simulated discount and never looks up a
      real customer.
- [ ] Test-only banner remains visible in the menu and checkout modal.
- [ ] Simulated Square and Teya confirmations work without a real terminal prompt.
- [ ] Terminal failure never shows a successful order confirmation.
- [ ] Closed categories and paused ordering behave as expected.
- [ ] Menu retry works after temporary Wi-Fi loss/recovery.
- [ ] After 35 seconds idle, the kiosk asks “Would you like to continue?”
- [ ] Continue keeps the current session and restarts the idle timer.
- [ ] Start over clears the cart immediately; no response returns to attract at
      the 45-second idle limit.
- [ ] Opening hours display the current shared weekly schedule.
- [ ] Collect allows checkout without a table number, even after entering one.
- [ ] A paid collection order displays COLLECT on the app KDS and on Square's
      ticket/fulfilment note; its completion action is Collected, not Delivered.
- [ ] Table service still requires a table number and retains Delivered.
- [ ] During an interrupted payment, “Do not pay again” and Check payment are
      shown; normal idle timeout cannot clear the payment or basket.
- [ ] Reloading the kiosk recovers the same payment without resubmitting checkout.
- [ ] Unknown or uncertain payments remain blocked for staff review; elapsed
      time alone never authorises another payment.
- [ ] In the trial panel, lose a checkout reply, verify one simulated order,
      then switch to Normal without resetting to confirm recovery.

- [ ] A manager's saved schedule appears in both the customer app and kiosk.
- [ ] Confirmation returns to attract after its displayed countdown; Done works.
- [ ] Staff long-press, incorrect PIN, configured PIN, PIN update/persistence and
      Android back/exit controls work.
- [ ] Relaunch still uses trial configuration and cannot load production OTA code.
- [ ] Device restart/reboot, operating-system screen pinning and rollback APK checked.

If no approved provider sandbox is available, leave the physical payment-terminal
handoff **unverified**, not passed. Both Sunmi printing and QR camera scanning
require native APK installation and physical TS2 checks; browser preview and
generated Android configuration are not hardware acceptance.

The earlier paid version-code-5 printer-test APK does not include this QR scanner.
The code-6 scanner APK predates protected checkout and the native options layout
fix. Its replacement code-7 trial build requires separate paid-build approval.

### Protected checkout rollout

The live API now requires a single-use checkout-attempt token. Older kiosk
clients receive an update-required response instead of taking an unprotected
payment; deploy the updated kiosk client alongside the server change.

The schema includes `kiosk_checkout_attempts` for cross-instance/restart
recovery. Apply schema changes through the normal database release process for
the deployment's configured database. No production migration, API publication
or native APK build was performed by the browser trial.

These changes do not enable offline card acceptance. If the original terminal
outcome cannot be verified, staff must check the original transaction before
charging again. Never clear application data merely to bypass that check.
