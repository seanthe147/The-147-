# Live kiosk customer check-in release preparation

## Scope

Use the Sunmi's keyboard-output scanner to assign an eligible customer to a
sale. Include verified active members and customers enrolled in the active
Square Loyalty programme, including zero-point/zero-discount customers.
Preserve existing QR references, Square identity, discount exclusions, explicit
Rewards consent, payment recovery and next-customer isolation.

This prepares a release. It does not publish, request a paid build, switch an
installed trial into live mode, authorize a test charge or certify hardware.

## Confirmed release blocker

The published API was checked on 7 December 2026. An empty-reference POST to
`/api/orders/kiosk-customer` returned **404**, not the new handler's validation
response. No genuine customer QR, customer lookup or sale was used.

**Do not release the live kiosk package until the backend is published and this
check passes.** The older member-discount endpoint is not a valid fallback:
Rewards-only and zero-discount customers must still be attached to the sale.

## Repeatable preparation checks

Preparation results on 7 December 2026: 14 server customer/linkage/points
fixtures, 5 checkout-recovery fixtures, 48 kiosk client/trial checks and 2 new
readiness-check fixtures passed. Both API and kiosk type checks passed.
The live endpoint probe deliberately failed closed on the confirmed 404.
Provider calls in the customer fixtures were mocked; no real points credit,
native delivery or payment was verified.

From the workspace root:

```sh
node --test artifacts/the-147-kiosk/scripts/check-live-customer-rollout.test.mjs
pnpm --filter @workspace/api-server run test:kiosk-customer
pnpm --filter @workspace/api-server run test:kiosk-recovery
pnpm --filter @workspace/the-147-kiosk run test:trial
pnpm --filter @workspace/api-server run typecheck
pnpm --filter @workspace/the-147-kiosk run typecheck
```

Get the current production URL through deployment information. Then invoke the
readiness checker with that URL followed by `/api`:

```sh
node artifacts/the-147-kiosk/scripts/check-live-customer-rollout.mjs --api-base <verified-HTTPS-API-URL> --probe
```

The probe submits only an empty QR reference, follows no redirects and times
out after 15 seconds. It fails closed on missing routes, unexpected success,
authentication gates, rate limits or server errors. A successful probe proves
only that input validation is deployed, not that real customer lookup works.

## Release order

1. Review and publish the merged backend via the normal Publish flow. Review
   any database diff; do not run production schema changes manually. Preserve
   the membership-or-Rewards access policy and existing customer ownership.
2. Repeat the invalid-input readiness probe. Stop if it does not pass.
3. Review the exact live kiosk source and Android native compatibility before
   authorizing delivery. The dedicated `sunmi-live` configuration uses live mode
   and the published `/api`; both copies of the profile must agree.
4. Verify the **generated/installed native update channel**, not just the
   profile's name. The raw app configuration currently has a `production`
   update header. Do not assume the installed device subscribes to `sunmi-live`
   without inspecting the final artifact. An installed `sunmi-trial` binary
   intentionally forces simulation even if JavaScript is given live settings.
   Never send live code down the trial channel to bypass that protection.
5. Obtain separate approval for any paid build or actual live publication.
   Previous trial-update approvals do not cover live delivery. Preserve
   installed recovery state; never clear data to change modes.
6. On the physical Sunmi, confirm scanning, remove/rescan, basket association,
   discount totals and next-customer reset. Include a Rewards-only customer
   with no member discount, an eligible member, and guest checkout.
7. After explicit venue authorization, observe one legitimate qualifying live
   sale. Verify the exact customer on the local and Square orders and relevant
   payment record; confirm applicable points in Square after its order is
   completed. Verify duplicate callbacks do not credit twice. Do not create a
   charge merely to complete this checklist.

## Points and payment boundaries

Scanning does not itself credit or spend points. The server rechecks the QR at
checkout and computes benefits. Points use Square's programme rules and the
existing per-order idempotency key after confirmed qualifying payment.
Collection orders may await fulfillment before Square considers them complete.
No Rewards account is created automatically and no points are redeemed.

Teya native SDK connection and device payment acceptance are a separate,
unverified dependency; see `TEYA_STAGING.md`. Preparing customer check-in does
not establish that a Teya terminal is connected or ready to take payment.

## Recovery / stop conditions

If check-in fails, offer staff assistance or a deliberate guest sale; never
silently claim the customer is linked or eligible for points. An uncertain
payment must use existing recovery rather than another payment attempt.
If physical acceptance fails, stop wider live release and keep the trial
installation and its simulation boundary intact. Do not reassign accounts,
overwrite QR references or change customer groups to force acceptance.
