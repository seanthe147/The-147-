---
name: Apple Wallet update lifecycle
description: Issuance eligibility versus updates to installed passes, and migrating existing static passes.
---

Keep eligibility checks for issuing a new customer pass separate from permission to update an
already-issued pass.

**Why:** A VIP customer can upgrade to a paid plan outside the QR rollout cohort, or have membership
held or expire. Denying the installed pass its updates would leave the old VIP label visible.
The pass remains customer identification, not financial entitlement; Square still decides discounts.

**How to apply:** Require the installed pass's own durable capability for refreshes, recheck customer
identity, and deliver the correct current or unavailable label without granting new membership.
Preserve its QR and identity across updates. Do not use an app session or Expo app push token for
Apple's pass-update protocol. Previously static passes need one replacement installation to
acquire update metadata; a new native build alone cannot upgrade an already-saved static pass.

Automatic delivery is best effort and depends on backend availability, network access and the
customer's Wallet update settings. Never describe it as immediate revocation or guaranteed erasure.
