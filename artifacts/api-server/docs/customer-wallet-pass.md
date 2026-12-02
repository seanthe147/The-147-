# The 147 customer pass for Apple Wallet

## Scope and status

The app account includes the existing customer QR card and an iOS-only **Save customer pass** action.
The action opens the server-generated `.pkpass` in the system browser for review and installation.
It does not claim to know whether the customer tapped Add in Wallet.

Customer QR access now requires a verified app account and one of: an active app membership,
membership in an active Square group mapped to a membership plan, or enrollment in the active
Square Loyalty programme. Staff-portal roles and QR-only test-account entries alone do not grant
access. Both `vip_staff` and `all` honor this eligibility rule; `all` no longer means every verified
account.
The pilot customer confirmed Square Handheld and iPhone Square POS customer assignment.
Square Register testing was previously deferred by the user. Its model, POS mode and any external
scanner requirement remain unverified; no specific additional hardware is established as required.
Use the [Register pilot and evidence checklist](customer-till-pilot.md#square-register-rollout--unverified--blocked-on-venue-hardware)
before claiming compatibility or buying a scanner. The user authorized Wallet implementation without waiting for that test.

On 24 November 2026, the user's securely configured signing identity passed validation against
the pass identifier and Apple G4 chain. A pass generated with a synthetic, non-customer reference
passed OpenSSL detached-signature verification. The signing certificate expires on 24 December 2027.
No private material was printed or written to the repository. The user subsequently confirmed
iPhone installation and Wallet-to-Handheld scanning. Automatic-update delivery still needs its
own real-iPhone check; a static-pass scan does not verify background updates.

The Wallet barcode carries the exact same Square customer reference as the in-app QR.
The app shows the customer's name below the QR, never the raw reference as text.
At the user's request the Wallet pass visibly includes the customer's account name and
membership type, fetched server-side at download time. The Wallet header is branded **THE 147 Rewards**.
Where Square Loyalty is linked, the pass also displays the live points balance; an unlinked
customer sees **Not linked**, and a temporary Square lookup failure does not block the pass.
Its barcode still contains only the reference; barcode alternative text shows the name. The pass
does not include email, date of birth, Square customer ID or payment information. It is copyable
identification, not authentication or proof of age.
Current Square group/discount rules still govern benefits. Signing, downloading or scanning a pass
does not create memberships or change customer groups.

The membership label is not live entitlement: inactive, held and expired subscriptions show
**No active membership**. An existing VIP/Staff/Platinum invitation may remain visible during a pending
paid upgrade, but a stale Square group never overrides an inactive local subscription.
Legacy Black/Maximum tiers display as **Platinum**. Configured update-enabled passes refresh
through Apple's pass web service; older snapshot passes must be saved again once to join it.
Staff must not use the printed membership label to grant benefits.
People with access to the saved pass can see its name and membership label, even after app logout.
They can also see the displayed points balance.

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
Initial issuance checks the current membership-or-Loyalty eligibility rule. Later authenticated
update requests deliberately retain the existing pass-update behavior; this eligibility change does
not immediately revoke previously installed passes.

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
rechecks each registered pass after two minutes and prioritizes membership and loyalty-point changes.
Larger queues, provider latency, retry backoff or an idle/stopped backend can delay checks.
Changes are pushed as empty APNs hints using the **Pass Type ID certificate**, not Expo app push
notifications or the Apple Pay merchant certificate. Failed delivery keeps the revision pending
with bounded exponential backoff. Invalid Apple destinations are removed without deleting a
device token that has since been re-registered.

Points are read from the existing Square Loyalty account without creating or linking an account.
Square loyalty events prioritize a pass refresh; periodic reconciliation catches missed hints.
The display is a balance snapshot and does not grant rewards or discounts.

Apple delivery is best effort, not an immediate guarantee. The phone must be online and Wallet
Automatic Updates must be enabled. A failed source lookup does not fabricate a membership
downgrade: it retries. Local holds/expiry take precedence over stale Square group labels.
The Wallet worker cannot take payments, change memberships, or modify Square customer groups.

### Release and real-device check

1. Republish the backend containing the branded pass and points lookup. The three additive
   Wallet tables and production web-service URL are already present in production; review the
   publish screen and do not overwrite production data.
2. Existing eligible pass holders use the app's existing **Save customer pass** action once more
   and accept the replacement in Wallet. A static old pass cannot acquire registration metadata
   on its own. Keep Automatic Updates enabled in Wallet.
3. Verify a device registration was received, then make an approved test-account membership
   change and confirm the Wallet label updates without replacing its QR/serial.
4. Check expiry/hold behavior using fixtures; do not take real payments just to test notifications.

No new native dependency or App Store submission is required for the pass branding and points
display. Republish the backend; a new app build is not required for compatible installed apps
that already have the save-to-Wallet action. Older static passes still need one replacement to
register for automatic updates. This does not submit or modify a pending iOS release.
Automated tests cover signing, authorization, display states, retry behavior and isolated
PostgreSQL registration/concurrency. Apple accepted the configured signing identity's APNs
connection and rejected a synthetic all-zero destination as expected; no real device was notified.
This does not replace the real-iPhone background-delivery check.

## Membership and Rewards eligibility

Republish the backend to make this phase available to compatible installed apps that already have
the Rewards QR shortcut and Account QR controls. This phase introduces no native dependency or
additional client operation; customers on older apps without those controls still need an app update.
The declared Drizzle schema includes a small reference-reservation table. It exists in development;
Replit's Publish database-diff step must add it to production before the new setup path can run.
The application does not create this table on startup.

1. The customer signs in to their customer account with a verified email.
2. Access is allowed for an active app membership, membership in an active Square group mapped to
   any active membership plan, or an account enrolled in the active Square Loyalty programme.
   A QR-only tester entry does not bypass these requirements.
3. For mapped Square-group members, the server verifies the linked Square profile or finds exactly
   one profile matching the verified email. For an active app member or Loyalty-enrolled customer
   outside a mapped group, the existing verified-email QR setup path is used.
4. Rewards exposes the existing compact **Show my QR code** shortcut. Account shows **Set up my till code**
   until the customer explicitly requests setup.
5. Setup reserves an opaque random reference durably before a version-checked Square update. Unique
   database constraints arbitrate retries and simultaneous requests across server instances. An existing
   compatible, uniquely owned reference is reused without a Square write; incompatible or conflicting
   references are left untouched with a staff-review error. A timeout is recovered by reading, never
   by silently generating a replacement reference.
6. Account displays the customer's name below the QR. On iPhone, **Save customer pass** creates the
   same QR in Wallet. Membership labels and Square Loyalty balances remain display information, not
   proof of till benefits.

Your pilot reference is preserved. No group, discount, subscription or payment is changed by setup.
Removing a customer from a mapped group blocks access only if they do not also have an active app
membership or active-programme Loyalty account. QR reads, setup and new Wallet downloads are checked
server-side. A previously installed Wallet pass or copied QR reference is not revoked by this change.
Square's live discount rules still decide benefits.

The default mode in this release is `vip_staff`. `CUSTOMER_TILL_ROLLOUT=all` does not bypass the
membership-or-Loyalty rule. Use `pilot` to restrict access to the configured pilot (which must still
qualify), or `off` to stop all app QR reads, setup and new Wallet downloads. Unknown values fail closed.
No bulk customer provisioning or production activation is performed by development tests.

## General customer rollout

For the coordinated member/Rewards QR and KDS stock release, use
[the release and live-check handoff](customer-qr-stock-release.md). Register scanner
verification remains a separate hardware pilot.

### Operator controls

`CUSTOMER_TILL_ROLLOUT` is a server-only, non-secret release control:

| Value | New app QR reads/setup and Wallet downloads |
| --- | --- |
| absent or `vip_staff` | Verified active members (including mapped Square membership groups) or customers enrolled in the active Square Loyalty programme |
| `pilot` | Original configured pilot only, and only if the customer meets the membership or Loyalty rule |
| unknown non-empty value | No access |
| `all` | All verified members or active-programme Loyalty customers; no unqualified accounts |
| `off` | Disable all app QR access, setup and new Wallet downloads, including the pilot |

No configuration is changed automatically. Keep `CUSTOMER_TILL_PILOT` intact: the original
pilot engine and configured payload remain unchanged, as do previously saved pass serials.
Disabling issuance cannot erase installed Wallet passes. Existing automatic-update support is
unchanged and separate from this rollout; this work does not enable or certify background delivery.
Membership text is display information saved into the signed pass, not an entitlement.

QR eligibility requires a verified app account and at least one of: an active app membership,
membership in an active Square group mapped to a membership plan, or an account in the active
Square Loyalty programme. An account login, a QR itself, or a QR-only test-account entry does
not grant eligibility. Membership still governs discounts; Square Loyalty enrollment governs
Rewards points.

On 1–2 December 2026, the user first approved a broader all-verified-account rollout, then
replaced that scope: QR access should be limited to Loyalty-enrolled customers and members.
This later eligibility rule supersedes the earlier all-account approval. It is implemented in
the app/API code but remains **not activated in production**: the required device checks,
backend/schema release and compatible app version are still pending. This does not verify Square
Register scanning, which remains a separate hardware pilot.

This eligibility gate stops QR display/setup and new Wallet-pass downloads for accounts that
do not qualify. It does not rotate Square customer references or immediately remove existing
Apple/Google Wallet passes or printed QR images; those codes may still scan until separately
revoked. No existing customer references or passes are changed by this eligibility update.

Readiness check on 1 December 2026: customer QR, Wallet and membership-billing automated tests
passed. A read-only query found the expected QR and Wallet tables in the Replit production
database, but database matching reported the app's `DATABASE_URL` as not connected; therefore
those tables are not confirmed as the published API's database. On 2 December 2026, the
production-scoped rollout variable still showed `vip_staff`; the deployment is active with a
successful build, but its effective runtime variable and database target were not confirmed.
No live setting or customer data was changed.
No production setting or data was changed. Resolve the actual API database/release target and
complete the device checks before activation.

### Rewards enrollment from app checkout

Loyalty enrollment is distinct from paid membership, but an account in the active Square Loyalty
programme is one route to QR eligibility. A signed-in customer sees the checkout offer only when
Square Loyalty is active, the customer has a usable phone number and no existing loyalty account
was found. The choice is off by default; the customer must select **Join before placing this order**.
The app creates or reuses the Square Loyalty account before payment so the normal completed-order
accrual can use the programme's rules. If payment is later cancelled, the loyalty enrollment remains.
Signing up, signing in or setting up a QR alone does not enroll a customer or award points. Guests
and customers without a usable phone number are not enrolled through this checkout offer.

### Identity and durable recovery

- GET never creates or links a Square customer, reserves a code or changes Square. A verified
  customer without a reservation sees the shortcut and must explicitly tap **Set up my till code**.
- Existing reservation and safely matching linked Square identity take precedence over email
  discovery. Otherwise every exact normalized verified-email result is inspected, across pages.
  Duplicate matches require staff review. Names are display-only and never used to choose identities.
- A historical linked ID resolving to a different canonical ID is not silently transferred in
  general mode. Staff must review the merge and existing reference/reservation ownership.
- A unique local operation reserves a random reference and stable Square idempotency key before
  any provider write. New customers are created with that reference in the same Square request.
  Existing compatible uniquely owned references are reused; unrelated references are never replaced.
- Verification enrollment, web/native membership signup, migration, reactivation and saved-card
  creation all use a shared per-account identity reservation in `customer_square_identities`.
  Whichever feature creates first owns the one durable provider attempt; competing features reuse
  the confirmed identity or return a retry message. Existing customer, membership and QR links
  are checked together, and a conflicting local link cannot be overwritten. QR setup cannot race
  background verification into creating a second customer or putting billing on another profile.
  If another feature created the profile without a reference, QR setup reserves and version-checks
  the subsequent reference assignment separately. QR setup itself never changes groups.
- Local customer links, subscription ownership and both old and new reservation tables are checked
  under a short database lock. Only local queries run under locks; Square requests run afterwards.
  Names and emails remain encrypted in the existing customer store. No derived search index is added.
- A durable `create_sent` or `reference_sent` marker is committed before the corresponding request.
  A timeout, crash or uncertain result permits read-only recovery using the saved identity/reference,
  never a second create or replacement. The provider receives a durable idempotency key as an
  additional safeguard. A crash between marking and sending intentionally needs staff review if
  read-only recovery finds nothing; availability is not allowed to override identity safety.
- For a persistently unconfirmed operation, staff should inspect the reserved reference, local
  ownership and Square record. Do not delete reservations, reset sent phases or rerun creation
  merely because a lookup is temporarily empty. Escalate reconciliation after confirming the
  provider outcome; there is no automatic destructive reset.
- Outages do not clear mappings. Unverified customers receive Account verification guidance.
  Conflicts are explained as staff-review errors; outages/uncertain outcomes have retry guidance.
- A QR identifies the customer in Square's **Add customer** scanner only. It is not authentication,
  proof of identity/age/membership or a payment credential. No groups, prices or discounts are
  changed. Non-members receive no membership-only benefit merely by setting up or saving a QR.

### Release checklist and order

1. Keep all-verified-account access disabled (`vip_staff`, or `pilot` for a smaller cohort). Review the additive
   schema for `customer_square_identities` and `customer_till_operations`, as well as the existing
   `customer_till_references` table. The shared identity table is also needed by verification
   enrollment and membership/signup flows even while general QR access remains disabled.
   Apply through the normal reviewed schema-release process; do not overwrite live data or put
   production DDL in startup/build scripts.
2. Release the backend first with those tables. Run the focused QR, ownership and Wallet checks
   listed below. Confirm the original pilot payload and an existing Wallet pass remain unchanged.
   `test:customer-qr` includes deterministic in-flight interleavings for QR versus verification
   enrollment and membership signup in both orders, with real database reservations, one provider
   creation and identical billing/QR ownership. `test:membership-billing` checks the existing
   billing behavior and routes after the identity coordination change.
3. Deliver a compatible app update containing the Rewards shortcut, Account setup and Wallet action,
   plus the new verification and staff-review messages. Older compatible controls can call these
   endpoints, but do not claim every installed binary contains them or supports a particular update.
   This change adds no native package and performs no app submission, build or mobile publishing.
4. Complete and record the physical checks below against the intended installed app version.
   Use approved accounts and no payment. Do not bulk-create customers or change their groups.
5. Release only with explicit operator approval. Check an active member, a Loyalty-enrolled
   non-member, an unqualified verified account (must be denied) and the pilot, including setup
   retry and correct customer attachment. Do not activate access for every verified account.
6. Use `pilot` to limit new app access to the configured qualifying pilot; use `off` to stop all
   app QR reads, setup and new Wallet downloads. Keep reservations and the pilot configuration.
   Previously issued passes/references are not revoked by either setting.

### Physical-device evidence

| Check | Recorded status |
| --- | --- |
| Original pilot: in-app scan on Square Handheld and iPhone POS | User-confirmed previously |
| Original pilot: real iPhone Wallet installation and Wallet-to-Handheld scan | User-confirmed previously |
| Loyalty-enrolled non-member: setup, restart, two-device reuse, correct name/customer on Handheld | **Not performed in development; required release check** |
| Intended app build: sign out, switch accounts, no former customer's QR or delayed Wallet handoff | **Not performed on physical hardware; required release check** |
| New Loyalty-enrolled non-member iPhone pass: name, same QR as app, re-add same pass | **Not performed on physical hardware; required release check** |
| Existing pilot pass preserved after backend/app update | **Required release regression check** |
| Square Register | **Not verified; user reports Zebra DS9308 ordered, exact SKU/arrival and no-payment customer-lookup pilot still pending** |
| Background Wallet membership delivery | Separate existing follow-up; not verified by static scan tests |

Fill in app version/build, phone OS, till device, date, account category, expected/actual result
and tester for each new check before activation. These pending checks are not represented as passes.

## Verification and operation

- `pnpm --filter @workspace/api-server run test:customer-wallet`: synthetic certificates only;
  checks pass identity, wrong keys/issuers, expiry, scoped link encryption/tampering/expiry,
  HTTP ownership, fresh mapping checks, private responses and exact QR contents.
  OpenSSL verifies the generated detached CMS signature.
- `pnpm --filter @workspace/the-147 run test:customer-wallet-link`: rejects external or malformed links.
- The original customer QR safety tests remain applicable.
- `pnpm --filter @workspace/api-server run test:customer-qr`: covers member-group eligibility,
  member-or-Rewards policy decisions, identity conflicts, existing references, group removal,
  concurrent setup and timeouts.
  It also starts a disposable PostgreSQL instance on a private Unix socket to verify reservation
  uniqueness and ownership using SQL exported from the actual declared Drizzle schema, without
  touching app data or Square.

### Test-account policy

QR-only test-account entries no longer bypass eligibility. Staff conducting a pilot must use an
account with an active membership or active-programme Square Loyalty enrollment. Do not change a
Square group or create a paid membership solely to make a test account qualify. Keep the original
pilot configuration intact; the pilot account itself must meet the same rule.

- Verify active membership plans and their mapped Square customer groups, and verify that an
  enrolled non-member's Square Loyalty account matches the customer profile being scanned.
- Publish the current backend source and accept the additive database change for
  `customer_till_references`. Do not overwrite production data with development data.
- No Expo dependency upgrade is required merely to enable server-side cohort eligibility in an
  installed app that already supports the current QR endpoints and controls.
- Recheck that the table exists in production and verify active members and Loyalty-enrolled
  customers can complete setup and scan correctly at the till, while an unqualified verified
  account is denied. No production customer setup or Square reference write is performed by
  development tests.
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
