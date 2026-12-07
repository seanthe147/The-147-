# Replacement Sunmi trial APK

## Build finished — 5 December 2026

**Status: owner confirmed the installed kiosk now opens on 7 December 2026,
after the approved trial OTA and channel correction. They also confirmed options,
the right-hand basket, hidden Android bottom bar and simulated checkout.
The original APK's embedded startup bundle is still faulty.**

Compilation and manifest/resource inspection passed, but those checks did not
establish successful native startup.

### Startup correction published; channel delivery verified

The approved Android OTA was published successfully on 5 December 2026.
On 7 December, the owner linked the `sunmi-trial` channel to its branch.
A native-style request now returns HTTP 200 and the exact approved update.
See [OTA repair results](OTA_REPAIR_RESULTS.md) for publication and asset-integrity
evidence. Sunmi startup, options, right-hand basket, hidden Android bottom bar
and simulated checkout are owner-confirmed. A separately approved menu-preloading
OTA was published on 7 December; its channel delivery and actual Android asset
are verified. The owner previously reported a roughly 20-second photo delay; a separate
photo-specific OTA published successfully at 1:22 pm GMT on 7 December.
Native channel delivery and the actual bundle are verified. On 7 December the
owner confirmed that photos now load quicker on the Sunmi, without supplying
a new timed measurement. No additional APK is needed.

The owner's Android stack reports `TypeError: undefined is not a function` in
`AttractScreen`. The exact cloud-build ref contains an older generated shared
API client without `useGetVenueOpeningHours`, which the newer welcome screen
calls on its first render. The kiosk files were synchronized, but the changed
shared client source was omitted from that release source synchronization.

Using those exact older client files in an in-memory TypeScript check reproduces
the missing export. The failed APK's Hermes bytecode calls the hook but does not
define it. An Android export of the corrected workspace includes the hook and
its request function. No SDK or native dependency change is needed for this
correction. Its approved trial OTA is published and channel delivery is verified;
physical startup and the four requested usability/checkout checks are
owner-confirmed. Live payment and hardware-integration acceptance are separate.

The startup repair passed 27 trial tests; the subsequent menu-preloading change
passed typecheck and all 30 tests. Release verification now traverses
workspace dependencies and includes the shared generated client, not just app
files/package manifests. The cloud post-install hook also runs the typecheck.
Before any release, synchronize and verify the exact complete release ref.

Keep the app installed and preserve its data. No additional APK build was started.

The previously supplied build-7 download is retained in chat for provenance,
not recommended for further installation until this failure is resolved.

The build completed at **3:52 pm GMT on 5 December 2026**. The artifact is
reported to expire on **19 December 2026 at 3:36 pm GMT**.

- Expo build: `59f18d6f-aeb5-4b57-9c19-1104d971a069`
- Source commit: `24554719aea9dce2f722fe8f96a6687671e44500`
- Dedicated source branch:
  <https://github.com/seanthe147/The-147-/tree/kiosk-trial/1.0.3-build-7>
- Profile: `trial`; platform: Android; distribution: internal APK;
  base directory: `artifacts/the-147-kiosk`; automatic submission: **false**.
- Verified app identity: version **1.0.3**, Android code **7**,
  runtime **1.0.3**, package `com.the147bradford.kiosk`.
- Cloud metadata confirms version **1.0.3**, code **7**, runtime **1.0.3**,
  Expo SDK **54**, source commit and channel. Dependency installation,
  native prebuild and compilation passed.
- Reported native configuration so far: Gradle **8.14.3**, Android build tools
  **36.0.0**, minSdk **24**, compile/target SDK **36**, NDK **27.1.12297006**,
  Kotlin **2.1.20**, KSP **2.1.20-2.0.1**. This does not include the Teya SDK
  or attempt to change the incompatible Teya toolchain.
- The source was prepared from the previous successful kiosk source, with
  current kiosk changes and matching installation inputs. Remote readback
  matched **82** kiosk/package/configuration/patch inputs.
- GitHub's default branch and the live application were not changed.
- The owner approved **one** APK build, with no simulator or sandbox usage.
  No OTA publication or store submission was requested.

## Update isolation

- Native channel: `sunmi-trial`. After correcting the missing mapping on
  7 December, a native-style channel request serves the approved Android repair
  for runtime `1.0.3`. See [OTA repair results](OTA_REPAIR_RESULTS.md).
- The public update endpoint returned HTTP 204 for Android/runtime 1.0.3 on
  that channel before the build. This is not an end-to-end OTA delivery test.
- Replacement source enables launch checks, retains the embedded bundle for
  offline startup, and does not force a reload during checkout.
- Earlier installed trial APKs with OTA disabled must be replaced once.

## Included changes and outstanding acceptance

Prepared source includes full-screen Android navigation settings, four-column
landscape products with a right-hand basket, bounded options windows, and the
protected test-checkout reservation/recovery flow.

Typecheck, 23 client tests and the web export passed. Prior isolated server
tests passed; landscape browser checks covered 1280 × 720, 960 × 540 and
800 × 480, including selection, basket quantity/removal and protected simulated
checkout. These checks do not establish native Android behavior.

The actual downloaded APK was inspected independently of source configuration:
- Package `com.the147bradford.kiosk`, version **1.0.3**, code **7**.
- Native runtime resource **1.0.3**, updates enabled, launch check **ALWAYS**,
  launch wait **0**, and native request header channel **sunmi-trial**.
- Native navigation resources: visibility **hidden**, behavior **overlay-swipe**.
- Actual manifest: minSdk **24**, target/compile SDK **36**.
- Native libraries include **arm64-v8a**, **armeabi-v7a**, **x86**, **x86_64**.
- Size: **106,171,579 bytes**.
- APK SHA-256:
  `ae34c586cf060c54b47391520cc7290bf65910e8b8282da9e4f2aeaadaefdae3`.

Install over the existing kiosk trial to retain settings/recovery data. If
Android reports a signing conflict, do not uninstall as an automatic fix;
investigate first to avoid discarding local state.

After installation, verify full-screen behavior, options, checkout/recovery and
trial-only OTA delivery on the Sunmi. The reported native crash remains
unconfirmed without device evidence. This proof must not charge, place live
orders or drive the production P2 Pro. Teya SDK work remains paused. No OTA
publication, store submission or additional build was performed.
