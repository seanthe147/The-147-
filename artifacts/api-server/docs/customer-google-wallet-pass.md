# The 147 Rewards in Google Wallet

## Current implementation

The signed-in customer account can open a Google Wallet save flow on Android after the existing
customer QR has loaded. The pass uses the same Square `reference_id` barcode as the in-app QR and
Apple Wallet. It shows the customer name, the server-resolved membership label and linked Square
Loyalty points when available. Square remains the authority for current benefits and discounts.

The customer-facing button uses Google's supplied **Add to Google Wallet** artwork. The mobile app
receives only a short-lived, encrypted server path; the signed Wallet JWT is generated server-side
and contains only the opaque Wallet object ID. The server rechecks the signed-in customer, verified
Square ownership and current pass details before redirecting to Google.

Each customer pass is represented by one stable Google Wallet Loyalty Object. Its object ID is a
one-way digest of the till reference; the reference is encrypted in the local database. Customer
names, membership labels, points and service-account credentials are not persisted in the new
Google Wallet table. Membership changes and Square Loyalty events queue a refresh. A production
worker retries failures and periodically reconciles saved objects; Wallet delivery is not
instantaneous.

## Required Google configuration

The approved Issuer ID is configured as the non-secret `GOOGLE_WALLET_ISSUER_ID`.
`GOOGLE_WALLET_SERVICE_ACCOUNT_JSON` must be added as a **server-side Replit Secret** containing the
Google Cloud service-account JSON key. Do not put the JSON key in the repository, app configuration,
`EXPO_PUBLIC_*` variables, chat, or logs.

Before enabling live issuance:

1. In Google Cloud, enable the Google Wallet API for the service account's project.
2. Add that service account's email as a user in the approved Google Wallet Issuer account with the
   **Developer** role.
3. Confirm the issuer dashboard grants publishing access. Google documents that a newly created
   issuer account starts in demo mode and produces `[TEST ONLY]` passes until publishing access is
   granted.
4. Set the service-account JSON using Replit's secure Secrets flow. The app keeps the in-app QR
   available when configuration is missing or rejected.
5. The first configured save creates the shared `THE 147 Rewards` pass class. Google must approve
   that class before customer objects can be issued; while review is pending, the app reports a
   recoverable setup message and leaves the in-app QR available.

The class logo uses the public `https://<published-app-domain>/assets/logo-147.png` asset. The
production API must be reachable at that stable HTTPS domain so Google Wallet can fetch it.

## Data and update behavior

- Pass enrollment follows the same verified account and Square customer QR eligibility rules as
  the existing Apple Wallet action; it does not enroll customers or modify Square.
- A pass is an identification and display card, not proof of age, authentication, membership
  entitlement, payment, or discount eligibility.
- On an account deletion, the local object record remains without the customer link so the worker
  can mark the Google object inactive. The pass cannot override current Square rules.
- The additive `customer_google_wallet_passes` table is defined in the shared schema. Production
  requires the normal reviewed database schema-diff step before the backend is published; the
  server does not create this table at startup.
- New backend routes are `/api/customers/me/google-wallet-pass-link` and
  `/api/wallet/google-customer-pass`. Only the authenticated account can request its own pass.

## Release and physical check

Publish the backend and apply its reviewed additive database schema first. Then release an app build
that includes the Android Wallet button. On a supported Android device, sign into an eligible test
account, open Account, add the pass, verify its name, membership and points, and scan it in Square's
customer lookup. Make a test membership or points change and confirm the existing Wallet card
updates without changing its QR. Do not use a customer payment to test this flow.

Automated tests cover credential parsing, JWT signing, QR parity, account authorization, redirects,
durable object reservations and queued refresh work. They do not replace the required real-device
Wallet test.

## Google references

- https://developers.google.com/wallet/retail/loyalty-cards
- https://developers.google.com/wallet/generic/getting-started/issuer-onboarding
- https://developers.google.com/wallet/generic/web
- https://developers.google.com/wallet/retail/loyalty-cards/test-and-go-live/request-publishing-access
