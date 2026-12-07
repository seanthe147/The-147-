# Isolated kiosk simulation API

This test harness mirrors existing kiosk endpoints; it adds no routes to the
production API and is not a Square or Teya sandbox integration.

Base path: `/kiosk-trial/api`. Every response includes
`X-Kiosk-Trial: simulation-only`. Unknown routes return 404, never proxy.
No database or external-provider modules are imported. Its launcher passes only
PATH, PORT, public opening-hours URL and development/trial flags, not inherited provider credentials.
The development launcher selects a read-only live menu source: one fixed public
`GET https://the147bradford.replit.app/api/menu`, no redirects or credentials.
Successful reads are cached for 60 seconds and concurrent reads are coalesced.
Failures after cache expiry return 503, never sample data or a live checkout fallback.
Opening hours use a separate credential-free GET to the workspace API's public
schedule. This does not connect trial checkout or simulated ordering status to
live writes or real payment providers.

## Test-only endpoints

- `GET /healthz`: `{mode: "kiosk-trial", simulated: true, livePayments: false,
  scenario, provider, orderCount}`. Always available during failure scenarios.
- `POST /control`: `{scenario, provider, reset?: boolean}`. Scenario must be one
  of `normal`, `kitchen-closed`, `bar-closed`, `ordering-paused`,
  `terminal-offline`, `server-error`, `timeout`. Provider is `square` or `teya`.
  Returns the health object. Invalid controls return 400. Browser cross-origin
  changes return 403. Reset clears counters and test prize-code usage.

## Mirrored kiosk endpoints

- `GET /menu`: live public category array in the launched preview, with kiosk-hidden
  categories/items excluded. Unit tests default to the synthetic fixture catalogue.
  Health includes `menuSource: "live" | "sample"`.
- `GET /opening-hours`: the seven-day schedule displayed by the kiosk. The
  launched trial reads only the workspace's public `/api/opening-hours` route
  without credentials, so manager edits appear in the app and kiosk preview.
  Failure returns 503 without a default fallback; unit tests use fixture hours.
- `GET /ordering-status`: existing `enabled`, `kitchenOpen`, `barOpen` booleans
  with explanatory test reasons.
- `POST /orders/kiosk-attempt`: create a single-use simulated checkout token.
- `POST /orders/kiosk-recovery`: read an attempt and its simulated payment state.
- `POST /orders/kiosk-attempt/close`: atomically close only an unused/rejected attempt.
- `POST /orders/kiosk-checkout`: protected token, cart, name, table/collect choice and optional test member QR
  request. Requires known trial variations/modifiers and positive quantities;
  prices are calculated from the selected menu source, not caller prices.
  Returns `appOrderId`, `ticketNumber`, `terminalCheckoutPushed`,
  `terminalProvider`, plus `simulated: true`, `totalPence` and a `receipt` object
  with `simulated: true`. Receipts use catalogue prices and contain no entered
  customer names/phone numbers. The printer-enabled trial offers an explicit
  test-print action; it never calls the real receipt/payment endpoints.
  Terminal failure returns 503 with `terminalUnavailable: true`;
  category closures return 503 with `kitchenClosed`/`barClosed`.
  Only an anonymous counter is stored in process memory, never order details.
- `POST /orders/kiosk-member-discount`: accepts only the fixed
  `147-TRIAL-MEMBER-123456` test code and returns a simulated 10% member discount.
  It never searches for or returns a real member.
- `POST /kiosk/redeem-prize-code`: `{code: "TRIAL147"}` returns
  `{prizeName, customerName: null, simulated: true}` once per reset. Other
  codes or repeat use return 404.

Control panel: `/kiosk-trial/`. Browser kiosk: `/kiosk-trial/app/`.
These are development-only services; there is no production run command.
The test checkout screen has a **Use simulated member QR · 10%** action. It
discounts only the simulated cart; the code is not valid on the live API.
