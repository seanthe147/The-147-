---
name: Kiosk payment recovery safety
description: Financial safety boundaries for interrupted kiosk checkout and terminal confirmation.
---

A lost HTTP/provider reply is not proof that a terminal rejected payment.
Reserve a durable single-use attempt before remote work; recover that same
attempt read-only instead of creating another order or asking for another card
payment. Preserve uncertain outcomes for staff review.

**Why:** The kiosk and terminal use independent cloud connections. One can lose
its reply while the other continues charging the customer.

**How to apply:** Keep attempt identity across app reloads, prevent shopping/idle
reset while unresolved, and close an unused attempt atomically before allowing
a new checkout. Persist before sending, not after success. Never treat a fresh
client idempotency key as recovery of an earlier payment.

Elapsed time must not turn an uncertain kiosk payment into an unpaid failure.

**Why:** Generic abandoned-order expiry can otherwise re-enable checkout for a
customer whose terminal payment completed during a network outage, and block a
late payment confirmation from reaching the kitchen.

**How to apply:** Exclude terminal-backed pending orders from age-only failure
or expiry rules. Require provider confirmation or informed staff review before
abandoning them; retain fail-closed behavior when recovery records are missing.
