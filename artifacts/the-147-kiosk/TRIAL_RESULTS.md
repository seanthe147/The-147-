# Sunmi TS2 trial results

Date: 30 November 2026.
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
- Prepared Android version code 3; Expo history showed an older failed attempt
  using code 2. No replacement cloud build has been started.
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
- No browser crashes or requests to unprefixed live API routes were observed
  in that pass.

Browser evidence and machine-readable results:
`generated-artifacts/kiosk-trial-results/`.
The browser flow was exercised before the final native-runtime resolver
extension; the final browser export and startup are checked separately.

## Issues fixed during preparation

- pnpm peers could select the customer app's React/native runtime, causing a
  browser hooks crash and an Android bundling/codegen failure.
- Checkout completion and idle timeout did not reliably return to attract.
- Cancelled modifier selections could remain when reopening an item.
- No explicit retry action was available after menu loading failed.
- Root-relative API URLs could discard a trial path prefix.
- Existing static production update headers required explicit trial OTA isolation.

## Still unverified / not performed

- No paid APK build, signing, installation or physical TS2 access.
- No hardware touch, keyboard, density/orientation, device policy or reboot tests.
- No real Square/Teya sandbox pairing or terminal handoff; responses were simulated.
- No live orders, payment attempts, emails or customer data changes.
- PIN update persistence and incorrect-PIN flow still need device acceptance.
- Existing live API is not a verified staging environment and was not used by
  these tests. The test service is development-only, not a published server.

The Sunmi trial task remains open until the approved APK and required device
acceptance evidence are available.
