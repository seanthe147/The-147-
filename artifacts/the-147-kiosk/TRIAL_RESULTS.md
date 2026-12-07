# Sunmi TS2 trial results

## Customer check-in — 7 December 2026

The approved camera-free scanner OTA is published, with cloud source/tests,
native trial channel and actual Android bundle verified. It still needs Sunmi
acceptance. See [scanner publication](MEMBER_SCANNER_RESULTS.md).

The owner subsequently requested that all eligible customer QR holders be
assigned to their transaction, earn applicable Rewards points and receive
entitled discounts. That broader change is prepared and automatically checked,
but has not been published to the installed kiosk or production. The trial
still uses fixed simulated customers only. See
[customer check-in evidence and limitations](CUSTOMER_QR_CHECK_IN.md).

## Startup recovered — owner confirmed 7 December 2026

**Latest:** the approved Android repair OTA published successfully. Its actual
Hermes asset was downloaded and integrity checked, with the missing function
present. On 7 December the owner linked `sunmi-trial` to its branch, and a
native-style request returned HTTP 200 with the exact approved update.
The owner subsequently confirmed that the app now opens on the Sunmi.
The owner also confirmed product options, the right-hand basket, hidden Android
bottom bar and completed simulated checkout. They reported slow initial product
loading, then approved a separate menu-preloading OTA. That Android-only update
is published and channel/asset verified. The owner subsequently clarified that
photos still take about 20 seconds. A photo-specific, bounded preloading and
render-window change passed 36 tests and Android export, then received separate
trial OTA approval. It published at 1:22 pm GMT on 7 December; the successful
cloud run passed all 36 tests, and native channel delivery plus the actual
Android bundle are verified. On 7 December the owner confirmed **“Photos load
quicker”** on the Sunmi after the update instructions. This is owner-confirmed
physical acceptance; no new timing or independent device trace was captured.
See [OTA repair results](OTA_REPAIR_RESULTS.md).

Initially, the owner installed build 7 and reported that it closed after the
logo, despite successful compilation and package inspection. Startup recovery
has now been confirmed after the approved trial repair and channel correction;
this does not establish that the original APK's embedded bundle works offline.

### Crash cause established from the supplied log

- Android reports `JavascriptException: TypeError: undefined is not a function`
  during the first `AttractScreen` render.
- The exact release ref's generated shared API client does not export
  `useGetVenueOpeningHours`, which the new screen calls.
- Substituting that exact older client source in an in-memory typecheck
  reproduces `TS2305` for that hook and its opening-hours response type.
- The failed APK contains the call but no definition for that hook. A corrected
  Android Hermes export contains both the hook and request-function definitions.
- Corrected workspace: kiosk typecheck passed; 26 trial tests passed, including
  regression coverage for detecting stale/missing shared release source.
- The new source verifier rejects the failed release ref's stale generated
  client, and future cloud builds run the typecheck before native compilation.

No native runtime/dependency change was needed. The owner subsequently approved
trial-only OTA publication; it succeeded after declaring the SDK-matched Babel
build preset. Channel delivery is verified and physical startup is owner-confirmed.

The compiled bundle contains the intended isolated trial API, React 19.1.0 and
its matching renderer. The actual APK contains the update/navigation modules.
Dependency diagnostics pass SDK package alignment but flag duplicate installed
React peers and the intentionally narrowed local Metro watch folders; those
findings alone do not identify this device crash.

The connected Observe error-report query is unavailable without an EAS
subscription; the owner instead supplied the Android crash stack. No subscription,
additional APK build, simulator session or data deletion was initiated. The later
trial-only OTA publication was explicitly approved.

## Replacement APK finished — 5 December 2026

Version **1.0.3 / Android code 7** finished building and its downloaded APK
passed native manifest/resource inspection: correct package/runtime,
trial-only update channel, enabled startup checks, hidden navigation and
transient swipe behavior. Actual minSdk is 24; compile/target SDK is 36.
The APK includes 32-bit and 64-bit ARM libraries.

See [REPLACEMENT_APK.md](./REPLACEMENT_APK.md) for the verified source, download,
hash and checks. Earlier entries below describe the state at their recorded
stage, including when this replacement was not yet built. **Physical device
acceptance, native crash resolution and end-to-end OTA delivery remain unverified.**

## Installed APK errors investigated — 5 December 2026

- The owner reported one crash while opening product options, options not
  appearing, and “A protected test checkout token is required” during checkout.
- Checked the exact source commit recorded by the finished 1.0.2 / code-6
  Expo build. Its checkout sheet posts directly without a reservation token and
  its root does not mount the later protected payment provider. It is not
  compatible with the current trial checkout contract; do not reuse its link
  as a current ready-to-test APK.
- The existing current-source payment provider already reserves/persists the
  token before submission. The new regression check observes the actual client
  request sequence; it does not inject tokens into checkout requests.
- Replaced max-height-only option windows with a shared explicit-height modal
  root, separate backdrop hit target, and an idle prompt/touch handling inside
  the same native window. Headers are bounded so choices retain scrolling space.
- Browser regression passed at 1280 × 720, 960 × 540 and 800 × 480: long modifier
  lists scroll/select, grouped size-to-modifier navigation, repeated open/close,
  and one protected simulated checkout. All API traffic was redirected to an
  in-process fixture-only trial server; no production or shared trial orders
  were created by this browser check.
- Kiosk typecheck, 19 client tests and 16 isolated server tests passed. The
  served trial now gives an explicit update-required message for tokenless
  clients; unknown saved tokens get a separate staff-assistance message.
- Reproduce the focused browser check after the web export with
  `node artifacts/api-server/kiosk-trial/options-browser-check.mjs`.
  Screenshots/results are generated under ignored
  `generated-artifacts/kiosk-options-results/`.
- Prepared release identity: **1.0.3 / Android code 7 / runtime 1.0.3**.
  **No code-7 APK was built or installed.** OTA was initially disabled;
  the subsequent owner-requested trial-only configuration is recorded below.
- **Native crash cause remains unconfirmed.** No Android logcat/tombstone,
  physical Sunmi access or native crash reproduction was available; browser
  passes do not prove that the reported Android crash is resolved.
- Teya SDK work remains paused and is not part of these trial fixes.

## Earlier results

### Trial-only OTA enabled in replacement source — 5 December 2026

- The owner explicitly requested OTA on the pending replacement APK. Older
  installed APKs remain unable to receive OTA and still need one replacement.
- Trial plugin now enables launch checks on `sunmi-trial`, retains the embedded
  bundle with zero launch wait, and overrides stale disabled/production metadata
  idempotently. There is no forced update/reload UI or timer during checkout.
- The native trial channel also forces trial-mode API guards if an OTA's
  bundled environment accidentally omits trial mode or says live.
- No OTA publication, remote channel/branch change, APK build or store
  submission was performed. Remote channel mapping and end-to-end update
  delivery still need verification before any release.
- Installed native compatibility remains mandatory; a new native module or
  toolchain change is not an OTA-only update.
- Kiosk typecheck, web export and all **23 client tests** passed, including
  stale-manifest replacement/idempotence and trial-channel API-mode protection.
  OTA delivery on an installed APK has not been exercised.

### Full-screen and right-hand basket additions — 5 December 2026

- Prepared in the same unbuilt **1.0.3 / Android code 7** replacement source.
- Added kiosk-only Expo SDK-54 navigation-bar module/configuration:
  `visibility: hidden`, `behavior: overlay-swipe`. Root subscriptions reapply
  hidden navigation after app resume and keyboard dismissal and are removed
  on unmount. Existing hidden status-bar behavior is retained.
- Verified the installed plugin's actual startup-resource transformation is
  idempotent and sets the expected visibility/behavior strings. This is a
  plugin unit check, **not a fresh generated native project or Android compile**.
- Removed the old 1100px breakpoint that placed the basket below products on
  density-scaled landscape displays. Widths of at least 640 logical pixels
  in landscape retain four product columns and a bounded right-hand basket.
  Portrait/smaller phone layouts retain the bottom basket.
- Browser regression passed at 1280 × 720, 960 × 540 and 800 × 480:
  basket/grid coordinates prove the basket is beside the grid; four product
  tile coordinates share one row; quantity adjustment and removal work
  without overflowing the basket. Modifier and protected simulated-checkout
  checks also passed. Screenshots include `right-basket-<width>.png`.
- Kiosk typecheck and all **22 client tests** passed. The unchanged isolated
  server tests had already passed (16 tests).
- **Not verified on Android/Sunmi:** actual system-bar hiding, edge-swipe
  transient behavior, resume/keyboard behavior, and the reported native crash.
  No new APK, cloud build, store submission or live payment was started.

Date: 1 December 2026.
Target reported by owner: Sunmi TS2, Android 9, physical display 1920 × 1080.

## Verified in the development workspace

- Separate credential-stripped simulation API is running; its exact URL is the
  current development hostname plus `/kiosk-trial/api`.
- API tests cover fixture menu, both provider simulations, catalog-owned pricing,
  closed kitchen/bar, paused ordering, terminal failure, server failure, timeout
  recovery, single-use prize redemption and rejection of invalid/unknown routes.
- Client safeguards reject a production API in trial mode, path traversal,
  absolute foreign request URLs and unexpected server identity.
- Trial profile/config and OTA-disable plugin tests pass.
- The approved trial APK finished as app version 1.0.1 / Android version code 5 /
  runtime 1.0.1. It includes the printer work and alcohol warnings, but predates
  camera access and member QR scanning.
- Current source is app version 1.0.2 / Android version code 6 / runtime 1.0.2.
  Its Android manifest check includes CAMERA and removes RECORD_AUDIO. This check
  is not an APK build.
- Kiosk TypeScript check passes.
- Browser trial kiosk exported successfully.
- Android JavaScript/Hermes bundle exported successfully using the kiosk's own
  native runtime. This is not an APK build or Android device execution.
- Trial config introspection confirms landscape, unchanged package identity,
  trial update channel, `updates.enabled: false` and Android updates metadata
  disabled. Native compilation/installed manifest verification remains pending.

## Browser journey results

At 1920 × 1080, using only the isolated server:

- Control panel applied a scenario.
- Square and Teya **simulations** completed checkout with modifiers, quantity
  edits, catalog-calculated totals, test confirmation and Done reset.
- Cancelling/reopening modifiers cleared the previous selection.
- Half/Pint grouping and Pint selection reached the cart.
- Idle reset dismissed checkout, cleared the cart and returned to attract.
- Kitchen closure was displayed.
- Server failure displayed a menu error; Try again recovered.
- At 960 × 540, staff long-press and default-PIN access opened the staff menu.
- At 1920 × 1080, the live-menu trial verified its simulated member QR, showed
  the 10% test discount and returned the discounted total for Bottled Water.
- The idle warning stayed hidden at 21 seconds and appeared after 30 seconds.
  Continue kept the cart, Start over cleared it immediately, and no response
  returned to attract after the additional 10-second window (40 seconds total).
- The welcome screen's Opening hours overlay displayed all seven days and matched
  the workspace app's public shared schedule exactly. This was a read-only check.
- The manager-only opening-hours read/write routes rejected unauthenticated
  requests. Validation/default expansion and isolated hours-loader tests passed.
- Menu availability now refreshes every 15 seconds, alongside ordering status.
- No browser crashes or requests to unprefixed live API routes were observed
  in that pass.

Browser evidence and machine-readable results:
`generated-artifacts/kiosk-trial-results/`.

## Current landscape and session revision

**Scanner clarification, 7 December 2026:** the owner requires the Sunmi hardware
scanner and confirmed it types into a focused field. A camera-free keyboard/HID
member screen passed local checks and received approval for one Android trial
OTA. That verified-source run succeeded; its published Android bundle and trial
channel delivery are verified. It is not yet device-accepted.
See [hardware scanner results](MEMBER_SCANNER_RESULTS.md). Earlier camera-based
browser evidence does not verify this hardware input path.

- Four product columns and a right-hand live basket passed browser checks at
  both 1920 × 1080 and 1280 × 800 logical viewports.
- Basket quantity changes, totals, whole-line removal, empty checkout disabling
  and opening the existing checkout sheet passed. The smaller stacked layout
  remained usable at 800 × 1080.
- The action is now labelled **Member check in**, including its scanner heading.
  The isolated test code still applied the simulated member discount.
- The latest session check supersedes the earlier timing above: the warning was
  absent at 31 seconds, appeared after 35 seconds, and an unanswered session
  returned to the welcome screen at the 45-second limit. Continue and Start over
  also passed.
- Test checkout displayed the simulated order number and receipt controls.
  Live payment and physical printing were not exercised, and the installed
  Android APK was not updated by this browser export.

## Collection checkout

- Added Table service / Collect choices. Collect requires a name but no table
  number, and switching from table service never submits a stale table number.
- Browser scenarios passed at 1920, 1280 and 800 logical pixels wide, including
  the simulated member discount, collection confirmation, receipt label and an
  unchanged table-service checkout. Every submitted order was simulated.
- Collection retains the explicit COLLECT note through the live route's saved
  app order and Square order input. Square's ticket name puts COLLECT first so a
  long customer name cannot truncate it away; existing PICKUP routing is unchanged.
- The actual staff KDS renderer passed fixture tests at 1024 and 1366 pixels:
  a prominent COLLECT label and Collected action for collection, Delivered for
  table service. No authenticated live staff session or physical Square KDS was
  exercised.
- API/kiosk typechecks, generated API library checks, two fulfilment unit tests,
  fifteen isolated trial tests and the two KDS regression tests passed.
- These checks did not publish the live API or build/install a new native APK.
  Confirm the label on the venue's Square KDS during controlled physical
  acceptance after updating both.
The browser flow was exercised before the final native-runtime resolver
extension; the final browser export and startup are checked separately.
The member QR test uses a fixed trial-only code and simulated checkout. It does
not identify a real customer or create a live order.

## Issues fixed during preparation

- pnpm peers could select the customer app's React/native runtime, causing a
  browser hooks crash and an Android bundling/codegen failure.
- Checkout completion and idle timeout did not reliably return to attract.
- Cancelled modifier selections could remain when reopening an item.
- No explicit retry action was available after menu loading failed.
- Root-relative API URLs could discard a trial path prefix.
- Existing static production update headers required explicit trial OTA isolation.

## Still unverified / not performed

- No version-code-6 APK, installation or physical TS2 access. The code-5 trial
  APK cannot use the camera-based QR scanner.
- No hardware touch, keyboard, density/orientation, device policy or reboot tests.
- No real Square/Teya sandbox pairing or terminal handoff; responses were simulated.
- No live orders, payment attempts, emails or customer data changes.
- PIN update persistence and incorrect-PIN flow still need device acceptance.
- Existing live API is not a verified staging environment and was not used by
  these tests. The test service is development-only, not a published server.
- The live member QR lookup and checkout validation are implemented in source
  but have not been published to the production API.

The Sunmi trial task remains open until the scanner-enabled APK and required
device acceptance evidence are available.
