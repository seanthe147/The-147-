# iPhone customer pass test release

## Prepared source

- App version: **2.8.14**
- Local iOS build number: **147**
- Expo runtime: **2.8.14**
- Bundle identifier preserved: `com.the147bradford.app`
- Android version code unchanged: **128**; no Android build was requested.
- This is a new binary candidate, not an OTA push to an older installed runtime.
- Launch's latest available iOS workflow reported success but supplied no version
  evidence. The local number is not proof that Apple has not already used it.
  Confirm the next accepted build number in the upload flow before uploading.

## Included customer pass behavior

The signed-in Account screen shows the existing pilot's customer QR. On iPhone,
the eligible customer can choose **Save customer pass** to open a short-lived
download in Safari and add the signed pass to Wallet. Non-pilot accounts do not
gain the feature in this release.

Eligible signed-in customers also see **Show my QR code** near the top of Rewards.
It opens the existing Account QR directly, without copying a customer identifier
into navigation. The shortcut is available independently of loyalty enrollment
and is hidden for signed-out, non-pilot and unverified accounts.

The pass is a customer identifier only, not membership or age verification.
Square remains responsible for current customer groups and discounts.
The user confirmed Square Handheld and iPhone POS scans for the existing QR;
scanning from Apple Wallet is a separate outstanding test. Square Register
testing remains deferred until the necessary hardware is available.

## Checks and release blockers

Preparation checks passed on 24 November 2026:

- iOS production JavaScript/Hermes export with the public API domain.
- Mobile TypeScript check.
- Six version/configuration unit tests and the Order menu pre-build check.
- The existing release gate: privacy notices and membership billing tests.

These are local checks, not a signed native archive, TestFlight upload, or
proof of on-device Wallet installation.

The actual signing identity was validated, and a synthetic pass passed detached
signature verification. These checks did not access or change a customer's
Square account.

Follow-up dependency assessment: all eight packages named by the online Expo
checker match the guidance bundled with the installed Expo 57.0.33 package.
The online checker recommends newer patches and its earlier failed result
remains recorded; it is not a clean dependency-check pass. No incompatible
installed version was demonstrated by this comparison, so no native packages
were upgraded merely to silence the recommendations. Native compilation and
physical-device behavior remain unverified.

The three required signing/session secrets were confirmed present in the
production environment through an existence-only check. This does not verify
the deployed source checkpoint or its live pilot mapping.

Before recommending publication:

1. Securely back up and remove the older signing credentials under `ios-creds`
   from the workspace upload source. Those files are currently tracked. Do not
   print, put into documentation, or copy their contents into chat. Merely adding
   them to ignore files does not establish that Expo Launch will exclude them.
   This preparation has not opened or removed them.
2. Retain the dependency assessment above with the release handoff. Reassess if
   Launch reports an actual native compatibility failure; do not describe the
   online checker as passing or silently upgrade the SDK.
3. Confirm production has `APPLE_WALLET_P12_BASE64`,
   `APPLE_WALLET_P12_PASSWORD`, and `SESSION_SECRET` securely configured, and that
   the existing pilot configuration and canonical Square link are available
   there. Never add signing secrets to `EXPO_PUBLIC_*` or app configuration.
4. Confirm the selected Launch source includes the prepared version and code.
   Existing successful publication alone does not prove that it includes them.

The user has not backed up the old signing files, so they must remain untouched.
In Replit's file tree, use the folder menu for `ios-creds` and select
**Download as zip**. Store the download securely on the user's Mac and check that
the expected files are present before authorizing removal from the workspace.
Do not create a public download link or attach the credential archive to chat.
Removing current files will not erase copies from Git history or revoke any
Apple credential.

## TestFlight handoff

Once the blockers are cleared, the user republishes the current backend/source
through Replit Publishing, then starts the iOS Expo Launch flow from Publish.
Use the existing Apple app. Replit's published source checkpoint is the input;
local `eas.json` is not the authority for Expo Launch configuration.

Verify the native release is configured for the public API domain
`the147bradford.replit.app`, not a workspace preview domain.
After upload and Apple's processing, enable the build for TestFlight testing.
This preparation does not build remotely, upload, submit for public App Store
review, or distribute an OTA update.

On the pilot's iPhone:

1. Install the new TestFlight build and confirm its displayed version/build.
2. Sign in, open Account and confirm the QR is visible above the profile.
3. Choose **Save customer pass**, then complete **Add** in Apple Wallet.
4. Open the installed Wallet pass and scan it through Square's Add customer
   workflow on Handheld; verify it selects the correct customer.
5. Confirm an expired download link asks for a new one without signing the
   customer out. Other accounts must not be able to obtain the pilot's pass.

An installed Wallet pass can remain after app logout. It must never be treated
as authorization, payment, proof of age, or an offline membership entitlement.
