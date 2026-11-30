# Isolated kiosk simulation API

This test harness mirrors existing kiosk endpoints; it adds no routes to the
production API and is not a Square or Teya sandbox integration.

Base path: `/kiosk-trial/api`. Every response includes
`X-Kiosk-Trial: simulation-only`. Unknown routes return 404, never proxy.
No database or external-provider modules are imported. Its launcher passes only
PATH, PORT and development/trial flags, not inherited provider credentials.

## Test-only endpoints

- `GET /healthz`: `{mode: "kiosk-trial", simulated: true, livePayments: false,
  scenario, provider, orderCount}`. Always available during failure scenarios.
- `POST /control`: `{scenario, provider, reset?: boolean}`. Scenario must be one
  of `normal`, `kitchen-closed`, `bar-closed`, `ordering-paused`,
  `terminal-offline`, `server-error`, `timeout`. Provider is `square` or `teya`.
  Returns the health object. Invalid controls return 400. Browser cross-origin
  changes return 403. Reset clears counters and test prize-code usage.

## Mirrored kiosk endpoints

- `GET /menu`: synthetic category array using the kiosk's existing menu types.
- `GET /ordering-status`: existing `enabled`, `kitchenOpen`, `barOpen` booleans
  with explanatory test reasons.
- `POST /orders/kiosk-checkout`: existing cart, name, table and optional phone
  request. Requires known trial variations/modifiers and positive quantities;
  prices are calculated from the fixture catalog, not caller prices.
  Returns `appOrderId`, `ticketNumber`, `terminalCheckoutPushed`,
  `terminalProvider`, plus `simulated: true` and `totalPence`.
  Terminal failure returns 503 with `terminalUnavailable: true`;
  category closures return 503 with `kitchenClosed`/`barClosed`.
  Only an anonymous counter is stored in process memory, never order details.
- `POST /kiosk/redeem-prize-code`: `{code: "TRIAL147"}` returns
  `{prizeName, customerName: null, simulated: true}` once per reset. Other
  codes or repeat use return 404.

Control panel: `/kiosk-trial/`. Browser kiosk: `/kiosk-trial/app/`.
These are development-only services; there is no production run command.
