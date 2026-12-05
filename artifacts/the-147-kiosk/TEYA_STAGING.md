# Teya POSLink staging — compatibility gate

Investigated on **3 December 2026**. **Integration blocked; not payment-ready.**

No Teya dependency, Kotlin bridge, staging payment screen, credential injection
or build profile has been enabled. This is the compatibility-blocker outcome
allowed by the integration plan, not a completed connection/payment flow.
Existing checkout, server-driven payments, browser simulation and the customer
app have not been changed.

## Selected release and evidence

Investigation pin: **`com.teya.epos:unified-sdk:1.10.0`**, the latest stable
release returned by Maven Central on the investigation date. This is **not**
an active Gradle dependency or an assertion that an older release is safe.

| Component | Installed kiosk baseline / existing native snapshot | Teya evidence |
| --- | --- | --- |
| Expo / React Native | 54.0.37 / 0.81.5 | No published Expo compatibility guarantee found in the four required guides |
| min SDK | 24 | Guide minimum 23; Android 9/API 28 clears both |
| compile SDK | 36 | Guide **37**, confirmed by the published POSLink Android AAR's `minCompileSdk=37` |
| target SDK | 36 | Do not change this merely to match compile SDK |
| Android Gradle Plugin | 8.11.0 in the kiosk-resolved RN Gradle plugin catalog | Guide minimum **8.13.2** |
| Gradle wrapper | 8.14.3 in existing generated kiosk snapshot | Guide minimum 8.13; wrapper is not the current blocker |
| Kotlin | 2.1.20 in kiosk-resolved RN catalogs | Guide says 2.3.0; **1.10.0 actually publishes Kotlin metadata 2.4.0 and depends on stdlib 2.4.10** |
| Native execution | Existing generated files inspected; `./gradlew --version` failed because no Java is installed | No fresh generation, Gradle dependency resolution, bridge compilation or APK evidence |

The native snapshot inspected was
`generated-artifacts/kiosk-printer-native/android`. It is ignored, pre-existing
output, not newly generated validation for this integration. Its settings use
`expoAutolinking.useExpoVersionCatalog()` and its Gradle properties contain no
SDK/Kotlin overrides. Baseline catalog values were independently read from the
installed **kiosk** dependencies, not the newer sibling customer app.
These are input/template facts, not versions observed in a successful Gradle run.

### Exact blockers, not a blanket incompatibility claim

1. Adding 1.10.0 to the unchanged baseline would violate its **binary AAR
   compile-SDK requirement (37 versus 36)**. Its Kotlin module metadata is also
   too new for the baseline Kotlin 2.1 compiler (2.4 versus the compiler's
   one-newer-minor tolerance).
2. Updating only to the guide's listed minimums is not a verified solution.
   Android's official AGP 8.13 release notes say the maximum supported API is
   **36.1**, whereas Teya requires **37**. Teya's current sample uses compile
   SDK 37, AGP 8.13.2 and Kotlin 2.3.10; that is useful reference code, but
   it does not resolve the published support discrepancy or prove Expo compatibility.
3. The installed Expo 54 autolinking plugin's Kotlin/KSP lookup ends at Kotlin
   2.2.20. Setting `android.kotlinVersion` to 2.3.x or 2.4.x without another
   supported KSP configuration causes its explicit “Can't find KSP version”
   failure. A manually supplied KSP override might address this one gate; it
   would **not** validate the rest of Expo, Compose, React Native or release D8/R8.
4. Native validation cannot currently resolve those questions here. Java,
   Android build tools and a connected emulator/device are unavailable. A
   browser/TypeScript check is not an alternative native compatibility test.

This does **not** establish that every kiosk-local override or a newer Expo
runtime is impossible. It establishes that the installed baseline is
incompatible unchanged, and no supported replacement combination has yet been
validated. Do not suppress unsupported-compile-SDK or Kotlin metadata errors,
force older transitive libraries, or silently change the customer app.

### Reproduce the non-native inspection

From the workspace root:

```sh
pnpm --filter @workspace/the-147-kiosk run test:teya-compatibility
pnpm --filter @workspace/the-147-kiosk run check:teya-compatibility
```

The second command intentionally exits **1 / `BLOCKED_BASELINE`** for the
current baseline. Exit **2** means either inspection failed or baseline
mismatches cleared but native validation is still required; it never reports
native success. It reads kiosk-local installed catalogs, fetches the pinned
public POSLink AAR/module, verifies its SHA-256, and parses its actual AAR and
Kotlin module headers. It needs Node's built-in fetch and `unzip`, not Java or
credentials. Temporary downloads are cleaned from ignored `generated-artifacts`.
It does not generate native output or modify any build configuration.

Inspected POSLink AAR SHA-256:
`d394fc996ac98cb492a67a5890e8bd7571d1ba364c34e3c1cf9cdaaad6c3cd6f`.
Its Kotlin module header begins with big-endian integers `3, 2, 4, 0`:
three version components, metadata version **2.4.0**.

## Supported routes to unblock

The chosen next step is **Teya compatibility guidance before toolchain
changes**. A ready-to-send request is in
[TEYA_SUPPORT_REQUEST.md](./TEYA_SUPPORT_REQUEST.md). It has not been sent;
the connection/payment work remains blocked pending a supported combination.

1. **Keep Expo 54:** obtain Teya's written, release-specific supported toolchain
   or a supported SDK release for this baseline. Include the table above and ask
   about the API-37/AGP-8.13.2 discrepancy, Kotlin metadata, and required KSP.
   Teya explicitly directs integrations that cannot meet its minimums to
   `partnersupport@teya.com`. Do not select an older SDK merely because it builds.
2. **Validate a kiosk-only toolchain/runtime change:** use a native-capable build
   environment to establish a Teya-supported compile-SDK/AGP/Kotlin/KSP/Gradle
   combination, first on the kiosk alone. A runtime upgrade needs its own
   approval and regression scope; no sibling app upgrade is implied. Record
   resolved Gradle versions, dependency tree, release compilation and generated
   manifest before implementing or claiming native support.

Neither route authorises paid cloud builds, production credentials, deploying
the API, updating the installed kiosk or testing on the production P2 Pro.

## Credential and implementation requirements after the gate

No `TEYA_STAGING_CLIENT_ID` or `TEYA_STAGING_CLIENT_SECRET` workspace secret
was configured when checked. Do not request them in chat. Once compatibility
is resolved, request a **development pairing application** from
`partner.teya.xyz` through the workspace Secrets flow. These are distinct
from existing server-side production Teya credentials.

The supported managed-native auth API takes the application's client ID/secret.
A future native build may inject these through private build inputs into
Android-only configuration, never Expo `extra`, `EXPO_PUBLIC_*`, JS or logs.
**An embedded native secret can still be extracted from an APK.** Build-time
injection prevents accidental source/bundle disclosure, not extraction by a
device owner. Confirm Teya's provisioning/rotation expectations before sharing
an APK; keep credentials staging-only. Merely adding workspace Secrets does not
automatically provision a remote build environment.

The published 1.10.0 sources were checked for the callback entry point
`com.teya.unifiedepossdk.TeyaPosLinkSDK`, returning `PosLinkSDK`.
The documented implementation remains:

- POSLink on TS2; a **separate** Teya mock terminal device/emulator. Not All-in-One.
- Native `isProductionEnv = false`, no JS environment selector and no
  production credential fallback. SDK-owned pairing UI via `setup`.
- Staff authorisation at the staging route itself, including direct navigation;
  a hidden link is not access control. The existing exit-PIN route alone is not
  proof of staff authorisation. Keep web/iOS/Expo Go explicitly unavailable.
- After setup, display only the selected store/terminal identifiers/names,
  not credentials or arbitrary SDK object/error dumps.
- A dedicated, fixed GBP test amount in integer pence; native durable
  reservation and stable transaction ID **before** `makePayment`.
- One SDK owner, UI-thread lifecycle handling, no duplicate submissions,
  and one listener per subscription with explicit cleanup.
- Reattach with `transactionsApi.subscribeToPayment` after restart or
  interruption; never re-run `makePayment` as recovery.
- Only a confirmed SDK `Successful` result means this **staging test**
  succeeded. Communication failure, timeout, missing callback, or failed
  resubscription remain unresolved and block another submission. Keep useful
  non-sensitive ePOS/gateway IDs, not receipt/card/auth data.
- No order/KDS/receipt APIs, checkout SDK fallback, production P2 Pro use,
  backend paid-state changes, refund/tip features or customer-app changes.

Pairing application credentials make `setup` display a code. On the **mock**
terminal: **Menu → POS integrations → Integrated mode → Enter pairing code**.
Device Code Flow credentials instead invoke Teya login/store/terminal selection;
the same setup call is used. No credentials must mean “not configured”, not
“connected”. The SDK stores pairing; validate cold-launch persistence rather
than inventing a local connected flag.

## Acceptance status

| Check | Status |
| --- | --- |
| Four required live Teya guides, stable Maven release, source and AAR inspection | Checked |
| Installed kiosk catalogs and existing generated native snapshot inspection | Checked; not a fresh native build |
| Compatibility-inspector unit tests | Passed: 5 tests |
| Live pinned-artifact inspection | Completed; returned `BLOCKED_BASELINE` / exit 1 with all three baseline mismatches |
| Existing kiosk trial regression tests / TypeScript | Passed: 19 trial tests and kiosk typecheck |
| Native Gradle execution | Blocked: Java missing |
| Fresh native generation, dependency resolution, Kotlin bridge compilation, release APK | Not performed |
| Staff-only route, missing-config/unavailable behavior, setup failure/success | Not implemented or tested |
| Pairing persistence, linked store/terminal, mock GBP payment states | Not implemented or tested |
| Duplicate taps, background/process-death recovery, subscription cleanup | Not implemented or tested |
| TS2 installation, Android 9 native support, separate-terminal mock acceptance | Not tested |
| Teya certification / production approval | Not sought; outside this proof |

After the gate, install an explicitly approved staging APK and the official
mock terminal app on separate approved devices/emulators. Verify staging-only
labelling and OTA isolation before connecting; do not replace an in-use kiosk
without a signing/rollback plan. Test approved, declined, cancelled and
communication-loss outcomes, rapid duplicate taps, backgrounding, process death
before/after submission, restart reattachment and repeated screen mounts.
Confirm no live orders, kitchen tickets or paid customer receipts are created.
Retain transaction references as evidence, never secrets or card data.
Mock acceptance and physical TS2 acceptance must be recorded separately.
Certification and a production rollout require Teya's separate approval.

The verification run above did not change any application UI or runtime source.
No workflow restart or browser test was used as evidence for native SDK support.
`java`, `javac`, `sdkmanager`, `adb` and `emulator` were not on the environment's
PATH. No paid build, production change, credential request or terminal test was
performed.

## Sources

- https://docs.teya.com/epos-sdk/poslink/android/getting-started
- https://docs.teya.com/epos-sdk/poslink/android/make-payment
- https://docs.teya.com/epos-sdk/setup-and-authentication
- https://docs.teya.com/epos-sdk/overview
- https://repo.maven.apache.org/maven2/com/teya/epos/unified-sdk/maven-metadata.xml
- https://repo.maven.apache.org/maven2/com/teya/epos/unified-sdk/1.10.0/unified-sdk-1.10.0.pom
- https://repo.maven.apache.org/maven2/com/teya/epos/unified-sdk-poslink-android/1.10.0/unified-sdk-poslink-android-1.10.0.module
- https://repo.maven.apache.org/maven2/com/teya/epos/unified-sdk-poslink-android/1.10.0/unified-sdk-poslink-android-1.10.0-sources.jar
- https://github.com/teya-engineering/unified-epos-sdk/tree/main/android-samples/poslink/EposPosLinkExample
- https://developer.android.com/build/releases/agp-8-13-0-release-notes
- https://kotlinlang.org/docs/gradle-configure-project.html
