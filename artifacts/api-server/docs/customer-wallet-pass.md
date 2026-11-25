# The 147 customer pass for Apple Wallet

## Scope and status

The app account includes the existing customer QR card and an iOS-only **Save customer pass** action.
The action opens the server-generated `.pkpass` in the system browser for review and installation.
It does not claim to know whether the customer tapped Add in Wallet.

Access now covers the existing customer QR pilot plus verified customer accounts whose actual
Square profile belongs to an active mapped VIP or Staff plan group (`vip`, `staff`, or `staff_internal`).
Staff-portal roles alone do not grant access. General customer rollout remains disabled.
The pilot customer confirmed Square Handheld and iPhone Square POS customer assignment.
Square Register testing requires additional hardware and was deferred by the user; that is not a
claim of Register compatibility. The user authorized Wallet implementation without waiting for that test.

On 24 November 2026, the user's securely configured signing identity passed validation against
the pass identifier and Apple G4 chain. A pass generated with a synthetic, non-customer reference
passed OpenSSL detached-signature verification. The signing certificate expires on 24 December 2027.
No private material was printed or written to the repository. The user subsequently confirmed
iPhone installation and Wallet-to-Handheld scanning. Automatic-update delivery still needs its
own real-iPhone check; a static-pass scan does not verify background updates.

The Wallet barcode carries the exact same Square customer reference as the in-app QR.
The app shows the customer's name below the QR, never the raw reference as text.
At the user's request the Wallet pass visibly includes the customer's account name and
membership type, fetched server-side at download time. Its barcode still contains only the
reference; barcode alternative text shows the name. The pass does not include email, date of
birth, Square customer ID or payment information. It is copyable identification, not authentication or proof of age.
Current Square group/discount rules still govern benefits. Signing, downloading or scanning a pass
does not create memberships or change customer groups.

The membership label is not live entitlement: inactive, held and expired subscriptions show
**No active membership**. An existing VIP/Staff invitation may remain visible during a pending
paid upgrade, but a stale Square group never overrides an inactive local subscription.
Legacy Black/Maximum tiers display as **Platinum**. Configured update-enabled passes refresh
through Apple's pass web service; older snapshot passes must be saved again once to join it.
Staff must not use the printed membership label to grant benefits.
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
cohort eligibility and the current Square reference are rechecked at download time. Links are
reusable only during their short lifetime to allow normal Safari fetching/retries. URLs must
not be logged, persisted or shared; a holder can download the pass during that window.
Both responses are private/no-store and prohibit referrers and search indexing.

Passes use a stable opaque serial so re-adding replaces the same pass rather than creating
duplicates. Installed passes are not remotely erased when a user logs out. Online update-enabled
passes can be marked unavailable after account deletion; offline devices or devices with updates
disabled can retain previously saved personal information.
Account eligibility and discounts must always be checked in Square.

## Automatic membership updates

The production-only, non-secret `APPLE_WALLET_WEB_SERVICE_URL` must be the stable published
HTTPS origin followed by `/api/wallet`. It must contain no query, fragment or credentials.
Do not use the development address and do not change or remove this URL after issuing passes
without maintaining compatibility for the installed passes that still call it.

With this configured, new/re-saved passes contain Apple's `webServiceURL` and a random,
pass-scoped `authenticationToken`. Token, serial and QR remain stable across downloads and updates.
The token is not an app session and cannot access other customer data or another pass.
Initial issuance still checks the rollout cohort. Later authenticated update requests deliberately
do not require continuing VIP/Staff eligibility, so an old pass can receive a downgrade, expiry
or an account-unavailable label instead of remaining stale.

The declared database schema adds `customer_wallet_passes`, `customer_wallet_devices`, and
`customer_wallet_registrations`. Use the normal development schema push and Replit Publish schema
diff; never add production DDL to startup or the build command. References, pass authentication
tokens and Apple push destinations are encrypted with the existing server `ENCRYPTION_KEY`.
Device library identifiers are stored only as hashes and redacted from application request logs.
No names or membership labels are persisted in these tables.

Apple registers devices through `/api/wallet/v1/...` using the pass token. Registration is
idempotent and a device may hold multiple passes. Unregistering one pass preserves its other
registrations. Diagnostic messages are bounded and acknowledged without being retained.
Revision tags are ordered under a short database lock; no Square or Apple network calls run
inside database locks. Competing renders cannot overwrite a newer membership snapshot.

A bounded worker runs every 30 seconds in production, using durable database leases. It normally
rechecks each registered pass after two minutes and prioritizes membership-subscription changes.
Larger queues, provider latency, retry backoff or an idle/stopped backend can delay checks.
Changes are pushed as empty APNs hints using the **Pass Type ID certificate**, not Expo app push
notifications or the Apple Pay merchant certificate. Failed delivery keeps the revision pending
with bounded exponential backoff. Invalid Apple destinations are removed without deleting a
device token that has since been re-registered.

Apple delivery is best effort, not an immediate guarantee. The phone must be online and Wallet
Automatic Updates must be enabled. A failed source lookup does not fabricate a membership
downgrade: it retries. Local holds/expiry take precedence over stale Square group labels.
The Wallet worker cannot take payments, change memberships, or modify Square customer groups.

### Release and real-device check

1. Publish the backend with the three additive Wallet tables and the production web-service URL.
   Review database changes and do not overwrite production data.
2. Existing eligible pass holders use the app's existing **Save customer pass** action once more
   and accept the replacement in Wallet. A static old pass cannot acquire registration metadata
   on its own. Keep Automatic Updates enabled in Wallet.
3. Verify a device registration was received, then make an approved test-account membership
   change and confirm the Wallet label updates without replacing its QR/serial.
4. Check expiry/hold behavior using fixtures; do not take real payments just to test notifications.

No new native dependency or App Store submission is required for compatible installed apps that
already have the save-to-Wallet action. This change does not submit or modify a pending iOS release.
Automated tests cover signing, authorization, display states, retry behavior and isolated
PostgreSQL registration/concurrency. Apple accepted the configured signing identity's APNs
connection and rejected a synthetic all-zero destination as expected; no real device was notified.
This does not replace the real-iPhone background-delivery check.

## VIP and Staff rollout

Republish the backend to make this phase available to compatible installed apps that already have
the Rewards QR shortcut and Account QR controls. This phase introduces no native dependency or
additional client operation; customers on older apps without those controls still need an app update.
The declared Drizzle schema includes a small reference-reservation table. It exists in development;
Replit's Publish database-diff step must add it to production before the new setup path can run.
The application does not create this table on startup.

1. The customer signs in to their customer account with a verified email.
2. The server reads their linked Square profile, or finds exactly one matching Square profile by
   verified email when no link exists. It does not create Square customers or infer identity from names.
3. Only actual membership of an active, mapped VIP/Staff Square group grants eligibility.
4. Rewards exposes the existing compact **Show my QR code** shortcut. Account shows **Set up my till code**
   until the customer explicitly requests setup.
5. Setup reserves an opaque random reference durably before a version-checked Square update. Unique
   database constraints arbitrate retries and simultaneous requests across server instances. An existing
   compatible, uniquely owned reference is reused without a Square write; incompatible or conflicting
   references are left untouched with a staff-review error. A timeout is recovered by reading, never
   by silently generating a replacement reference.
6. Account displays the customer's name below the QR. On iPhone, **Save customer pass** creates the
   same QR in Wallet; VIP/Staff group names supply the membership snapshot when no active local
   subscription exists.

Your pilot reference is preserved. No group, discount, subscription or payment is changed by setup.
Removing a customer from the eligible groups blocks subsequent app QR reads, setup and Wallet
downloads; a previously installed static Wallet pass cannot be remotely removed. Square's live
discount rules still decide benefits.

The default mode in this release is `vip_staff`. Set the server-only non-secret
`CUSTOMER_TILL_ROLLOUT=pilot` and republish to pause cohort access while preserving the pilot.
There is deliberately no `all` mode: other non-empty values fail closed to pilot-only access.
No bulk customer provisioning or production activation is performed by development tests.

## Verification and operation

- `pnpm --filter @workspace/api-server run test:customer-wallet`: synthetic certificates only;
  checks pass identity, wrong keys/issuers, expiry, scoped link encryption/tampering/expiry,
  HTTP ownership, fresh mapping checks, private responses and exact QR contents.
  OpenSSL verifies the generated detached CMS signature.
- `pnpm --filter @workspace/the-147 run test:customer-wallet-link`: rejects external or malformed links.
- The original customer QR safety tests remain applicable.
- `pnpm --filter @workspace/api-server run test:customer-qr`: covers the original pilot and VIP/Staff
  eligibility, identity conflicts, existing references, group removal, concurrent setup and timeouts.
  It also starts a disposable PostgreSQL instance on a private Unix socket to verify reservation
  uniqueness and ownership using SQL exported from the actual declared Drizzle schema, without
  touching app data or Square.

### Publishing this phase

Individually approved QR-only testers may be configured in production using
`CUSTOMER_TILL_TEST_ACCOUNTS`, a JSON array of `{customerId, squareCustomerId}` pairs.
Both identities are pinned and the verified email must still match Square on every request.
This does not change customer groups, create paid memberships or grant discounts. Test-only access
does not label a customer as VIP/Staff on the pass. An empty or absent list grants no test exceptions.
Removing an entry blocks future access unless the customer independently qualifies through Square.
Keep the original pilot configuration intact when adding testers. Setup remains customer-initiated,
and uses the same durable reservations, conflict checks and versioned Square update as group access.

- Verify the production VIP and Staff plans are active and mapped to their Square customer groups.
- Publish the current backend source and accept the additive database change for
  `customer_till_references`. Do not overwrite production data with development data.
- No Expo dependency upgrade is required merely to enable server-side cohort eligibility in an
  installed app that already supports the current QR endpoints and controls.
- Recheck that the table exists in production and verify one VIP and one Staff account can complete
  setup and scan correctly at the till. No production customer setup or Square reference write is
  performed by development tests.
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
