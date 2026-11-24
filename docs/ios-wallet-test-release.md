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

Before recommending publication:

1. Securely back up and remove the older signing credentials under `ios-creds`
   from the workspace upload source. Those files are currently tracked. Do not
   print, put into documentation, or copy their contents into chat. Merely adding
   them to ignore files does not establish that Expo Launch will exclude them.
   This preparation has not opened or removed them.
2. Resolve or explicitly assess the previously failing Expo dependency alignment
   check. Do not confuse passing TypeScript or bundle export with this check.
3. Confirm production has `APPLE_WALLET_P12_BASE64`,
   `APPLE_WALLET_P12_PASSWORD`, and `SESSION_SECRET` securely configured, and that
   the existing pilot configuration and canonical Square link are available
   there. Never add signing secrets to `EXPO_PUBLIC_*` or app configuration.
4. Confirm the selected Launch source includes the prepared version and code.
   Existing successful publication alone does not prove that it includes them.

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
