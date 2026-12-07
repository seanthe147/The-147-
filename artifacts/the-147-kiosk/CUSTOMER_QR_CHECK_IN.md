# Customer QR check-in, transaction association and Rewards

## Status

Prepared and checked locally on 7 December 2026. **Not yet published to the
installed kiosk or deployed to production.** This is separate from the
approved scanner-only OTA documented in `MEMBER_SCANNER_RESULTS.md`.
No APK build, real payment, production deployment or native SDK change was made.
Teya native integration remains paused pending guidance.

### Approved scope for review and merging

On 7 December 2026 the owner chose **Prepare kiosk work for merging** after
being told that the public trial server cannot receive these fork changes
until they are reviewed and applied. This handoff covers the user-requested
Sunmi kiosk trial repairs, scanner-based customer check-in, customer/order
association, separate membership benefits and Rewards eligibility, and the
guarded trial OTA workflow.

The original Teya native SDK connection/payment deliverable is **unfinished
and deferred pending Teya guidance**, not implemented by this handoff.
`TEYA_STAGING.md` records the exact compatibility blockers and
`TEYA_SUPPORT_REQUEST.md` preserves the guidance request. No Teya Kotlin bridge,
native dependency, connection screen or SDK test payment has been enabled.

After applying the changes to the main app:

1. Restart its existing **artifacts/api-server: Kiosk Trial** workflow.
   Do not create a duplicate trial service or switch the installed API origin.
2. Verify both fixed simulated customer fixtures at the installed trial API
   URL, including its simulation-only header. The publication hook performs
   the same check and must not be weakened.
3. Refresh and compare the complete release-source snapshot with the merged
   source, including any review fixes and shared generated client files.
   The earlier 441-input verification is historical evidence, not permission
   to omit subsequent changes.
4. Use the owner's approval for **one Android trial OTA** only after those
   checks pass. No customer check-in publication run has consumed that approval.
   Verify the workflow result and native trial-channel delivery before saying
   that the update is available.
5. Separately record physical Sunmi acceptance with the HID scanner and both
   simulated customer types. Real Square payment/Rewards credit and Teya
   hardware acceptance have not been verified. No live-charge or production
   release approval is implied.

### Approved trial publication is blocked

The owner approved one customer check-in trial OTA on 7 December 2026.
Pre-publication verification matched all 441 kiosk, API and shared workspace
inputs against an isolated release snapshot. No APK build, cloud publication
workflow or production deployment was started.

The API URL embedded in the installed trial still returns HTTP 404,
`Trial route not found; live API fallback is disabled`, for
`POST /kiosk-trial/api/orders/kiosk-customer`. The updated service in this fork
passes the fixture checks, but that does not update the main app's public trial
server. Merge the prepared kiosk/customer changes into the main app and restart
its existing trial service, then repeat the public contract check before using
the approved OTA publication. Do not switch to live API routes or a temporary
different API to bypass this requirement.

The manual `sunmi-trial-customer-check-in.yml` workflow now checks both fixed
simulated customer fixtures, the trial isolation header and the response
contract before running its remaining checks or publishing. It fails closed
if the public trial API is absent or incompatible. The previous scanner-only
OTA remains the last verified available update.

The guarded workflow passed Expo YAML validation. Four direct checks of its
actual publication hook confirmed that valid member/Rewards fixtures pass,
a missing route blocks, the wrong simulation identity blocks, and the current
public trial API blocks as expected. No cloud publication run was submitted.

The owner requires every eligible customer QR holder to be assigned to the
transaction, earn applicable Rewards points and receive entitled discounts.
Eligible still means a verified existing account with active membership or
enrollment in the active Rewards programme—not all verified accounts.

## Behaviour

- Customer check-in uses the Sunmi keyboard-output scanner, never a camera.
- `/api/orders/kiosk-customer` validates an existing QR and its unique Square
  reference, local verified account, current membership/mapped groups and active
  Rewards enrollment. It never creates a profile, provisions a QR or enrolls
  anyone in Rewards.
- Rewards-only customers and active members with zero food/drink discount are
  accepted. Account association does not depend on a positive discount.
- Fresh mapped groups determine group-backed benefits. A stale group-synced
  subscription does not grant a discount. Calendar paid-through dates use the
  existing venue-day policy.
- The public scan response contains only eligibility, discount percentage and
  existing Rewards enrollment status. No names, emails, local/Square customer
  IDs, loyalty account IDs or QR references are returned.
- Checkout submits only the QR reference, then revalidates it before creating
  any order. It attaches the exact server-resolved local customer ID to the
  local order and the Square customer ID to the Square order. Email remains
  encrypted through existing storage.
- Customer-linked Square Terminal requests include both the existing Square
  order and customer IDs. Teya's existing confirmed-payment tender
  reconciliation includes the same customer ID. Guest terminal requests retain
  their previous shape and API version. No payment fallback or second charge
  was introduced.
- The confirmation and durable recovery response carry non-sensitive customer
  association/benefit flags. Changing the QR on an already reserved attempt is
  rejected, not reassigned to another customer.
- Removing/replacing the QR, closing the sheet or ending its session invalidates
  in-flight scan responses. Checkout is blocked during lookup or while the
  scanner is open. Customer IDs/discounts supplied by clients are never trusted.
- Existing member discount exclusions and venue-wide Square deals remain in
  effect. Rewards-only customers are not shown a false “member discount” or
  “no items qualified” message. No Rewards points are redeemed automatically.

## Rewards completion

Points use Square's **order-based** programme calculation, not a local guessed
points-per-pound formula. The local order must be confirmed paid and linked to
an existing account in the active programme. No scan, pending/cancelled payment
or guest order can award points.

Square requires the associated order to be `COMPLETED`. Paid pickup orders may
reach that state later during fulfillment; order-completion notifications
provide a further accrual opportunity without changing kitchen/order state.
Square payment, terminal completion, Teya-success reconciliation and staff
payment confirmation share the existing `order-loyalty-<local order id>`
idempotency key. Repeated completion notifications can retry **points only**,
not payment, and do not intentionally award twice. Provider failures are
logged without account details; there is no new scheduled accrual retry queue.

Relevant official guidance checked on 7 December 2026:

- [TerminalCheckout fields](https://developer.squareup.com/reference/square/objects/TerminalCheckout)
- [Take payments for orders](https://developer.squareup.com/docs/terminal-api/take-payments-for-orders):
  Square Terminal 6.62+, existing `OPEN` order, amount equal to the full total;
  order-based checkout completes the order automatically, subject to fulfillment.
- [Hardware capabilities](https://developer.squareup.com/docs/in-person-payment-options#checkout-flow-and-key-capabilities):
  order itemization is documented for the UK.
- [Loyalty points](https://developer.squareup.com/docs/loyalty-api/loyalty-points):
  completed Square order required for order-based accumulation.

The new customer-linked Terminal request uses the documented `2026-11-18` API
version. Other Terminal requests retain `2024-01-18`. Terminal software and
merchant-account acceptance have **not** been verified on venue hardware.

## Trial separation

The trial server still imports no real customer database or payment SDK:

- `147-TRIAL-MEMBER-123456`: simulated member, 10% discount, no Rewards enrollment.
- `147-TRIAL-REWARDS-123456`: simulated Rewards customer, no member discount.

Both can demonstrate simulated order association. All other customer QR codes
are rejected by the trial without real lookup. No real order, points, payment
or kitchen ticket is created. The existing protected attempt token, fixed
pricing checks, recovery, receipt safeguards and no-live-fallback boundary stay
in place. The scanner offers both fixed test cases only in trial mode.

## Automated verification

- OpenAPI regenerated; shared library declaration/typecheck passed.
- API server and kiosk typechecks passed.
- 14 customer eligibility, privacy/error, exact linkage, payment wire-contract
  and paid-order Rewards tests passed. Square HTTP calls were mocked.
- 48 kiosk client/trial configuration tests passed, including zero-discount
  response parsing, stale response/session invalidation and scanner guards.
- 18 isolated trial server tests passed, including Rewards-only customer
  association, guest checkout, immutable customer ownership on recovery,
  discount pricing and protected checkout.
- 5 durable checkout/recovery tests passed.
- Android JavaScript/Hermes export passed using the installed kiosk SDK 54 /
  React 19.1 / React Native 0.81.5 runtime. Local export used `EAS_BUILD=1` solely
  to select the existing workspace-aware Metro watch folders, as cloud exports
  do. An initial export without that flag could not traverse the pnpm entry
  symlink; it was not an application/runtime compatibility failure.
- Managed API, kiosk trial server and kiosk preview restarted successfully.
  Proxy checks confirmed the API health and new request validation, and both
  simulated customer cases returned the correct guarded trial responses.
  A 1280 × 720 preview screenshot showed a healthy trial welcome screen; it
  does not exercise the interactive check-in/payment screens.

These checks do **not** establish native scanner input delivery, real account
ownership in Square, points credited by Square or production terminal payment.
No interactive browser acceptance or physical Sunmi/customer payment test has
been performed for this expanded change. Production requires the normal merge
and separately authorised release, not just installing the scanner-only OTA.
