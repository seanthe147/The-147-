---
name: Kiosk Rewards completion
description: Why customer-linked kiosk points must not depend solely on a local paid-status transition
---

Customer-linked kiosk payment completion and points accrual are separate
operations. Every confirmed completion path must use the same order-based
Square Loyalty idempotency key, even if another callback already marked the
local order paid.

**Why:** Terminal completion, payment webhooks and Teya confirmation can arrive
in either order. Gating points on the first local pending-to-paid transition
can skip them. Square's order-based Loyalty API also requires a `COMPLETED`
Square order; a paid pickup ticket can still await fulfillment.

**How to apply:** Preserve exact customer association on both the order and
terminal payment. Allow later Square order-completion notifications to retry
points, without modifying fulfillment or initiating payment again. Do not
promise immediate points from a scan or local paid status, and keep simulation
separate from actual provider credit.
