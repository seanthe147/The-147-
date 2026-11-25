# iOS release preparation: 2.8.15

Prepared on 25 November 2026 for the existing The 147 app. This document is
preparation, not evidence of an Apple upload, approval or public release.

## Release identity

- Marketing version: **2.8.15** (previously 2.8.14).
- Local iOS build number: **148** (previously 147).
- Expo runtime: **2.8.15**, isolating this native patch release from older binaries.
- Existing iOS bundle identifier: **com.the147bradford.app**, unchanged.
- Android version code: **128**, unchanged; no Android submission is requested.
- Expo SDK remains **57**. The merged patch versions and their verification are
  recorded in [the patch maintenance report](expo-sdk57-patch-release.md).
- Signing certificates, merchant entitlement, Apple team and Expo project identity
  are unchanged.

The latest available Expo Launch session returned no publishing workflows.
Consequently, Apple's highest uploaded build number and release status are not
confirmed. **148 is the next local candidate**, not a remotely reserved number.
Before starting the upload, check App Store Connect for a conflicting build or
an existing review that needs resolving. If Apple already has build 148 or higher,
use a higher unused build number before publishing the release source.

## Included work and rollout boundaries

- Includes the merged SDK 57 compatibility patches.
- Includes the existing customer QR interface and Wallet-saving action.
- QR access remains limited to the approved pilot, explicit test exceptions and
  Square VIP/Staff customer groups. This is not a public QR rollout.
- Square's current customer groups and item restrictions still determine till
  discounts; the QR itself does not grant membership or prove age.
- Wallet automatic updates are a server feature, not a reason to change native
  signing or add an entitlement to the customer app.
- Apple Wallet passes now use the **THE 147 Rewards** brand and show linked
  Square Loyalty points. This server-generated pass change needs a backend
  republish, not a new iOS binary.
- The three new Wallet tables were confirmed present in production, read-only,
  during this preparation. This does not prove physical-device registration or
  background delivery.
- Existing static Wallet passes must be saved again once and replaced to acquire
  the update service metadata. Leave Automatic Updates enabled in Wallet.

## Verification

Release-specific checks passed:

- Main mobile TypeScript check.
- Source/configuration pre-build check, including the Order-card regression test.
  Despite the script's name, it does not generate native projects.
- Effective public Expo configuration: version/runtime **2.8.15**, iOS build
  **148**, unchanged bundle identifier and Android version code.
- iOS Hermes JavaScript export with the verified production API hostname injected:
  **2,521 modules**, an **8.2 MB** bundle and assets. Output is in the ignored
  `generated-artifacts/ios-2.8.15` directory, not in source control.
- Whitespace/diff check.

Reuse the valid dependency and regression evidence in the patch maintenance report
for unchanged source. JavaScript export does not establish native compilation,
signing, Face ID, payment-sheet operation or successful submission. The remote
Expo Launch build runtime and Apple's release availability remain unverified.

The restarted browser preview rendered the home screen and privacy dialog.
Existing web icon-font 404s and the desktop DevTools missing-GTK warning remain;
this browser check does not certify the native iPhone appearance.

Published runtime output contained a Wallet reconciliation retry warning.
A subsequent read-only production work-selection query succeeded with no due
passes. This is not proof of background delivery or a confirmed persistent fault;
include registration and an actual pass refresh in the iPhone acceptance test.

## User-controlled publishing and testing

1. Confirm the candidate version/build is available in App Store Connect.
2. Republish the project after these release configuration changes. Expo Launch
   uses the published source checkpoint, not arbitrary unsaved workspace changes.
3. Start a fresh iOS Expo Launch from Publish, selecting the existing Apple app.
   Do not reuse an older source session or create a new app listing.
4. Wait for the Apple upload to process, then install the new TestFlight build.
5. Check login restoration across tabs, membership status/management, QR access
   for an eligible account, and that the same QR identifies the same till customer.
6. Save/replace the Wallet pass, check its name and membership, and verify an
   approved membership change reaches the installed pass. Do not create a real
   charge or alter a customer's membership solely for an unattended test.
7. Check Apple Pay/card payment-sheet presentation, cancellation and failure
   handling. Real payment and Face ID behavior require the actual iPhone build.
8. Square Handheld and iPhone Square POS scans were confirmed previously.
   Square Register customer lookup remains deferred pending the required hardware.
9. Only submit for public App Store review after the TestFlight checks pass.

No native build, Apple upload, signing change, customer mutation, payment, OTA
publication or store submission was performed by this preparation.

## Suggested What's New text

Improved customer QR access and Apple Wallet pass support, with compatibility
updates and reliability improvements.
