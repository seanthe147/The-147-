# Member/Rewards QR and KDS stock release

## Scope approved for release

- Verified accounts with an active membership (including an active mapped Square
  membership group), or enrollment in the active Square Loyalty programme, qualify
  for app QR setup/read and new Wallet downloads.
- An account without either entitlement does not qualify. Rewards enrollment
  remains an explicit opt-in; signing in does not enroll anyone.
- Leave existing references, installed passes, printed codes, groups and discount
  rules unchanged.
- The Order tab follows Square's location-specific sold-out status. The venue
  manages that status in Square KDS, which already updates the tills.

This document is a release handoff, not evidence of a production release.
The live KDS check below has not been performed. The operator has now confirmed
that the scanner works on the venue's Square Register. This is physical-hardware
confirmation from the venue, not an automated compatibility certification; the
scanner model and Register/POS versions have not been recorded.

### Software preparation acceptance

On 2 December 2026, the operator approved separating the prepared software changes
from the physical Register pilot so the software can be reviewed and merged on its
own. Completion of software preparation means the implementation, automated
checks and release instructions are ready. It does **not** mean production was
updated, the live KDS check passed, or the Register/scanner setup was verified.

## Safe release order

1. Merge the API and app changes together into the main application.
2. Release the updated API before enabling a broader cohort on an older API.
   In the new API, an absent rollout variable or the existing `vip_staff` value
   already includes qualifying members and Rewards customers. No change to `all`
   is needed; **do not set `all` on an older build**, where it may mean every
   verified account. `pilot` and `off` remain restrictive controls.
3. Deliver the updated app through the existing authorized release process.
   Backend eligibility alone does not install the stock-refresh or QR-refresh
   changes in an older native app.
4. Confirm the effective API configuration, intended Square location and database
   target in the main release environment. Do not copy pilot identity values into
   release notes or alter production customer records to make a test pass.

No production configuration is changed by this handoff.

## QR acceptance checks

Using approved accounts, check:

- A verified active member qualifies.
- A verified Loyalty-enrolled non-member qualifies.
- A verified account with neither entitlement is denied.
- An unverified account is denied.
- A cached group-synced membership cannot grant access after removal from the
  current Square group. Cancelled/expired local memberships do not independently
  qualify; a separate valid membership group or Rewards account can still qualify.
- After a customer explicitly joins Rewards from checkout, returning to the
  account screen rechecks QR eligibility without a logout/login.
- Existing references and installed passes remain unchanged.
- Newly requested Wallet passes apply the same server eligibility gate.

Do not enroll test customers in production merely to complete a checklist.
Use an already eligible account or a customer who independently wants to opt in.
No payment is required for these checks.

## Live KDS acceptance check

Observe a legitimate stock change made by venue staff; do not change live stock
solely for an unattended automated test.

1. Record an affected item's name, variation, Square location and installed app
   version. Use the same catalog variation at the till and in the app; similarly
   named duplicate catalog items are not the same product.
2. Observe staff mark the item unavailable in KDS. Confirm the till updates, then
   confirm the active Order screen and any open size/extras selector show it as
   unavailable and prevent adding that variation.
3. Observe a legitimate return to available in KDS. Confirm the till and app
   restore availability. Check an existing basket line also loses its unavailable
   warning.
4. Allow Square propagation and an Order refresh cycle. The active Order tab
   polls every 15 seconds; the API's Square-menu cache lasts 10 seconds. This is
   not a guarantee of immediate display or an upper bound on Square/network delays.
5. If KDS/till and app disagree, inspect the same location and variation's Square
   catalog `location_overrides.sold_out` and `sold_out_valid_until`, plus any
   independent app staff-portal restriction. Clearing a KDS flag does not clear a
   deliberate app restriction. Do not force an item available over Square's
   sold-out state.
6. Confirm the catalog-update webhook subscription in the release environment.
   KDS manual availability must not depend solely on inventory-count events;
   the periodic catalog read remains the fallback.

Record both observed transitions and times before calling the live stock check
complete. Do not take payment.

## Automated checks

```sh
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/api-server run test:customer-qr
pnpm --filter @workspace/api-server run test:customer-wallet
pnpm --filter @workspace/api-server run test:menu
pnpm --filter @workspace/api-server run test:latency
pnpm --filter @workspace/the-147 run typecheck
pnpm --filter @workspace/the-147 run test:order-release-check
```

Automated tests do not prove KDS propagation, phone Wallet installation or
Register scanner compatibility.
