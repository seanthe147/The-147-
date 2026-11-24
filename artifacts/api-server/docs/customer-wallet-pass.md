# The 147 customer pass for Apple Wallet

## Scope and status

The app account includes the existing customer QR card and an iOS-only **Save customer pass** action.
The action opens the server-generated `.pkpass` in the system browser for review and installation.
It does not claim to know whether the customer tapped Add in Wallet.

This remains restricted to the existing customer QR pilot; it does not enable all customers.
The pilot customer confirmed Square Handheld and iPhone Square POS customer assignment.
Square Register testing requires additional hardware and was deferred by the user; that is not a
claim of Register compatibility. The user authorized Wallet implementation without waiting for that test.

On 24 November 2026, the user's securely configured signing identity passed validation against
the pass identifier and Apple G4 chain. A pass generated with a synthetic, non-customer reference
passed OpenSSL detached-signature verification. The signing certificate expires on 24 December 2027.
No private material was printed or written to the repository. Actual iPhone installation and
Wallet-to-till scanning still require confirmation; these checks did not publish an app update.

The Wallet barcode carries the exact same Square customer reference as the in-app QR.
The app shows the customer's name below the QR, never the raw reference as text.
At the user's request the Wallet pass visibly includes the customer's account name and
membership type, fetched server-side at download time. Its barcode still contains only the
reference; barcode alternative text shows the name. The pass does not include email, date of
birth, Square customer ID or payment information. It is copyable identification, not authentication or proof of age.
Current Square group/discount rules still govern benefits. Signing, downloading or scanning a pass
does not create memberships or change customer groups.

The membership label is a saved snapshot, not live entitlement: inactive, held, pending and expired
subscriptions show **No active membership**. Legacy Black/Maximum tiers display as **Platinum**.
The pass explains that it must be saved again after a membership change. There is no automatic
Wallet refresh service; staff must not use the printed membership label to grant benefits.
People with access to the saved pass can see its name and membership label, even after app logout.

## Secure signing configuration

Pass Type ID: `pass.uk.co.the147.customer`.
The team identifier is read from the matching Apple-issued certificate, not inferred from app settings.

Required server-only Replit Secrets:

- `APPLE_WALLET_P12_BASE64`: the base64-encoded exported `.p12`, containing the Pass Type ID certificate
  and its matching private key.
- `APPLE_WALLET_P12_PASSWORD`: the export password, exactly as chosen in Keychain Access.

The existing `SESSION_SECRET` scopes and encrypts short-lived download capabilities and must be at
least 32 characters. Never reuse a customer login/session token as a pass-download token.
Do not print, attach, email, commit or place signing credentials in `EXPO_PUBLIC_*` variables.
Use the secure secrets form. Never upload a `.p12` through chat or ordinary file-upload forms.

Public certificate asset: `AppleWWDRCAG4.pem`, downloaded from
https://www.apple.com/certificateauthority/AppleWWDRCAG4.cer and converted from DER to PEM.
This is Apple's public G4 intermediate, not a private signing credential.
Apple lists G4 for Pass Type ID certificates at
https://developer.apple.com/help/account/certificates/wwdr-intermediate-certificates.

The server verifies the signing identity's Pass Type ID, team format, certificate validity,
Apple intermediate signature and matching private key. Invalid/missing signing configuration
returns a clear 503 without disabling the in-app QR or crashing startup.

## Download security

The authenticated POST endpoint uses the session's customer identity, not a caller-supplied ID.
It verifies the existing Square mapping read-only and creates a two-minute AES-GCM encrypted
capability containing only a customer ID and expiry. The URL has no readable personal information.

Safari downloads with this scoped capability, not the app's login token. Account availability,
pilot eligibility and the current Square reference are rechecked at download time. Links are
reusable only during their short lifetime to allow normal Safari fetching/retries. URLs must
not be logged, persisted or shared; a holder can download the pass during that window.
Both responses are private/no-store and prohibit referrers and search indexing.

Passes use a stable opaque serial so re-adding replaces the same pass rather than creating
duplicates. There is no pass-update web service. An already installed static pass is not
remotely erased when a user logs out, changes membership or deletes their app account.
Account eligibility and discounts must always be checked in Square.

## Verification and operation

- `pnpm --filter @workspace/api-server run test:customer-wallet`: synthetic certificates only;
  checks pass identity, wrong keys/issuers, expiry, scoped link encryption/tampering/expiry,
  HTTP ownership, fresh mapping checks, private responses and exact QR contents.
  OpenSSL verifies the generated detached CMS signature.
- `pnpm --filter @workspace/the-147 run test:customer-wallet-link`: rejects external or malformed links.
- The original customer QR safety tests remain applicable.
- Real Apple signing and installation require the user's credentials; synthetic certificate tests
  do not establish that an iPhone will accept a live pass.
- After secure setup, verify install on a real iPhone, re-add behavior and scanning the Wallet QR
  on Handheld without taking payment. Register remains a separate deferred check.

Renew the Pass Type ID certificate before expiry. Export its matching identity to a replacement
`.p12`, update both secrets securely and restart/redeploy the server. Test a new pass on an iPhone
before retiring any previous credentials.

## Release impact

No native dependency, Wallet-reading entitlement, iOS bundle identifier or app version was changed.
The handoff uses the existing React Native system browser link support. This feature does not by
itself add a native build requirement, but that does not certify any particular installed build
for OTA compatibility. An ordinary backend republish alone cannot update the installed app's UI.
Verify the intended installed native runtime before choosing a supported mobile release route.
No publish, store submission or mobile update is performed by this implementation.

Apple's branded Add to Apple Wallet button is not imitated. The account uses a neutral text
action that opens Safari; a future native PassKit button/sheet would require separate native
implementation and release assessment.
