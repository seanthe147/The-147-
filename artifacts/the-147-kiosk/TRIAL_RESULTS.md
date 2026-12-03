# Sunmi TS2 trial results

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
