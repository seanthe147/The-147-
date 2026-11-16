---
name: Customer search privacy
description: Customer search must retain encrypted storage without additional derived search indexes.
---

Keep the current encrypted customer-search approach. Do not add a blind index or derived search-token representation without new approval.

**Why:** On 2026-11-16 the user chose “Keep current encrypted search” after being told that hashed search tokens reveal repeated fragments and patterns.

**How to apply:** Improve projection, batching and response size without adding searchable PII representations. Document that partial matching still requires decrypting candidate records.
