---
name: Billing operation recovery
description: Safety boundaries for reducing database lock time around Square membership mutations.
---

Never optimize Square membership mutations by moving network calls outside a transaction without a durable reservation. A lost response is not proof that Square rejected a mutation.

**Why:** Repeating a swap/cancellation after an ambiguous timeout can create conflicting financial actions. Short database locks must still serialize intent across instances, and webhook changes must not be overwritten by stale request state.

**How to apply:** Reserve before remote work, revalidate under the subscription lock before sending and finalizing, and retain uncertain operations. A retry may reconcile a confirmed remote outcome read-only; it must not blindly resend. Conflicting local state requires review rather than automatic replacement. Preserve explicit rejection retry behavior.
