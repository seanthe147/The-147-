# Expo SDK 57 patch maintenance

Assessment date: 24 November 2026. This is dependency maintenance, not a mobile
release or a change to customer QR eligibility.

## Selected versions

The online `CI=true expo install --check` initially failed with nine patch
recommendations. They were checked against the official
[`expo@57.0.34` compatibility snapshot](https://unpkg.com/expo@57.0.34/bundledNativeModules.json),
npm's exact-version dependency/peer metadata and publication timestamps before
installation.

| Direct package | Previous | Selected |
| --- | --- | --- |
| expo | 57.0.33 | 57.0.34 |
| expo-updates | 57.0.28 | 57.0.29 |
| expo-build-properties | 57.0.23 | 57.0.24 |
| expo-constants | 57.0.24 | 57.0.25 |
| expo-image-picker | 57.0.21 | 57.0.22 |
| expo-location | 57.0.23 | 57.0.24 |
| expo-notifications | 57.0.25 | 57.0.26 |
| expo-router | 57.0.31 | 57.0.32 |
| expo-splash-screen | 57.0.11 | 57.0.12 |
| @expo/cli | 57.0.34 | 57.0.35 |

The explicit CLI pin advances because Expo 57.0.34 requires `^57.0.35`. Required
supporting resolutions are `@expo/config@57.0.12`,
`@expo/fingerprint@0.20.17`, `@expo/inline-modules@0.1.10`,
`@expo/metro-runtime@57.0.19`, `@expo/router-server@57.0.16`,
`expo-asset@57.0.22` and the CLI dependency `agent-cli-detector@0.1.8`.
The older duplicate `@expo/config-plugins@57.0.12` is no longer needed;
the already-installed 57.0.13 remains.

All newly resolved packages were older than 24 hours when checked. The Expo
patches were published on 23 November, approximately 34.7 hours before this
installation; `agent-cli-detector` was published on 18 November.
No release-age exceptions were added. The workspace security policy, overrides,
patches, build-script allowlist and audit exceptions are unchanged.
No dependency diagnostics were excluded or disabled.

React remains **19.2.3**, React Native **0.86.3**, and the app remains on
**Expo SDK 57**. Unrelated direct dependencies and native workarounds are preserved.
The kiosk's existing shared Expo peer-context references follow the new runtime;
its own declared SDK and package pins were not upgraded.

## Local verification

Run from the workspace root using the pinned pnpm **10.26.1**.
The local Node runtime was **24.22.3**.

- `pnpm install --frozen-lockfile` passed in the workspace.
- A second frozen installation passed in a fresh directory with **no existing
  node_modules**, using copied workspace manifests, lockfile, workspace policy
  and patch files, with normal allowed install hooks. It reused pnpm's download
  store, not the workspace's installed dependency tree.
- `pnpm --filter @workspace/the-147 run check-expo-deps` passed online:
  **Dependencies are up to date**. This supersedes, rather than hides, the initial
  failing patch recommendation.
- `pnpm --filter @workspace/the-147 run check-expo-config` passed.
  Comparing before/after introspection showed only updated plugin version
  metadata, not changed permissions, entitlements or generated native settings.
- `pnpm run typecheck:libs` passed, followed by type checks for the main mobile
  app, API server and kiosk.
- Existing `test:customer-qr` passed: 25 fixture tests plus disposable PostgreSQL
  ownership/concurrency checks.
- Existing `test:customer-wallet` passed: 10 fixture tests and one disposable
  PostgreSQL integration test. No actual Wallet signing secret was read.
- Existing mobile Wallet-link, payment-sheet/card-field, Google Pay error and
  local-data-reset tests passed: 27 tests.
- Existing customer QR shortcut/gating checks passed: 5 tests.
- Existing login credential compatibility and authentication queue tests passed:
  3 tests, run through `run-square-test.mjs src/latency-auth.test.ts`.
- `pnpm run validate:release` passed: 104 tests, including privacy notices,
  isolated membership billing, staff login/logout, web idle expiry and native
  session preservation. Provider operations were fixtures and database tests
  used disposable PostgreSQL, not customer records.
- `pnpm test:dependency-security` passed: 13 tests.
- Existing release-configuration and version-bump tests passed: 6 tests.
- `node scripts/prebuild-check.js` from the app directory passed. Despite its
  name, this script checks source/configuration and does **not** generate native
  projects. No Expo prebuild or native compilation was performed.
- `CI=true pnpm exec expo export --platform all --max-workers 2 --output-dir
  ../../generated-artifacts/expo-patch/export` from the app directory passed.
  It produced iOS and Android Hermes JavaScript bundles, a web JavaScript bundle,
  HTML and assets. This exercises Metro and asset processing, not Xcode/Gradle.

The resolver still reports the pre-existing kiosk peer warning:
`@types/react-dom@19.2.5` expects `@types/react@^19.2.0`, while the SDK 54 kiosk
uses `@types/react@19.1.17`. That unrelated pin was not changed or suppressed;
the kiosk type check passed.

## Preview and limitations

The managed Expo workflow was restarted after the dependency batch.
`/status` returned `packager-status:running`, and the iOS development manifest
reported SDK **57.0.0**. The browser rendered the existing home page and privacy
dialog without an application exception.

This was a frontend smoke check, not an authenticated browser journey.
The API workflow was not running, so API requests returned 502; live data and
signed-in behavior were not verified through that preview. Startup also reported
the unchanged React Native desktop DevTools binary's missing `libgtk-3.so.0`.
Metro and browser rendering continued. Neither warning was hidden, and no
startup, environment or application code was changed to suppress them.

Native compilation, signing, Expo Go on a physical phone, native payment sheets,
Face ID, notification delivery, camera/location behavior, Wallet installation and
TestFlight/App Store/Google Play delivery are **not established by local tests or
JavaScript exports**. The kiosk was type checked, not device tested.
The remote Expo Launch build runtime was not exercised.

## Release impact and safe iPhone handoff

Native package versions changed. Use a **fresh iPhone/TestFlight binary** for
device testing; do not assume an older installed binary is OTA-compatible just
because the runtime string matches. Do not push an OTA update from this work.

The static `app.json` is byte-for-byte unchanged: version **2.8.14**, runtime
**2.8.14**, local iOS build **147** and Android version code **128** are retained.
These are local configuration facts, **not** confirmation that those build
identifiers are unused remotely. Before a later authorized release, check current
App Store Connect/Expo Launch release facts and choose an unused build identifier.
No identifier was bumped or certified reusable here.

After these changes are merged, a separately authorized iOS release should use
Replit Publishing and **Expo Launch from Publish**, selecting the existing Apple
app. Confirm that Launch uses the updated published source checkpoint and the
correct release API destination. Existing sessions can refer to older source.
Follow the current [iOS upload guidance](https://docs.replit.com/build/mobile-upload-ios)
and [TestFlight guidance](https://docs.replit.com/build/mobile-testflight), not the
legacy EAS CLI scripts. No publishing, upload, EAS CLI invocation, native project
generation or store submission was performed in this task.

On a fresh TestFlight build, verify login/logout and session restoration, the
approved pilot/VIP/Staff QR gating, unchanged QR identity, Wallet addition and till
scanning, and payment-sheet cancellation/error handling without a real charge.
Preserve the existing rollout restrictions; this update does not enable general
customer QR access or alter membership, merchant, signing or account settings.

## Recovery and evidence

Before dependency resolution, the existing manifests, lockfile and app/native
configuration inputs were copied into a private ignored recovery directory
outside the app. Archive extraction and comparisons confirmed restoration of
those inputs. The directory is excluded from web deployment; Expo Launch excludes
`.local`. No credentials were included. The recovery and raw verification outputs
are workspace-local and are not a durable cross-fork backup.

The committed manifest and lockfile diff is the durable dependency change record.
To undo this patch set later, reverse only this dependency diff (not unrelated
Wallet changes), restore its matching lockfile, and run a frozen install.
Local check logs and export outputs are under ignored
`generated-artifacts/expo-patch/`. The disposable clean-install tree was removed
after its successful check; the small baseline recovery archive was retained.
