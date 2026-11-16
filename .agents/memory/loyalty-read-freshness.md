---
name: Loyalty read freshness
description: Why loyalty balances and account reconciliation have different cache policies
---

Cache loyalty program configuration briefly and duplicate-account reconciliation freshness for a bounded interval, but never cache the points balance.

**Why:** till-created stub accounts can coexist with a customer's main account. Trusting a persisted account ID forever can hide their real points, while searching every identity on every screen refresh unnecessarily adds several external round trips.

**How to apply:** reconcile on initial linkage, identity changes, expiry or a definitively missing account. Select the highest-lifetime-points account. Preserve known mappings on provider failures, and only mark reconciliation fresh when all identity searches succeeded. Birthday credit responses must fetch a post-credit balance; don't reuse a pre-credit snapshot.
