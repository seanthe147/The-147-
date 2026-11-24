---
name: Square till hardware
description: Venue hardware confirmed for customer identification planning.
---

The user confirmed that the venue uses Square Handheld and Square Register.

**Why:** Customer QR identification needs to work on the actual tills, not just generic iPad POS.

**How to apply:** Verify customer-search scanning on both device types before promising compatibility. Handheld QR-reading capability alone does not prove customer-reference lookup support in the configured POS mode.

The user confirmed on 24 November 2026 that the personal reference-ID QR added the customer in the Square POS app on iPhone.

**Why:** This is an observed successful customer-identification flow, rather than inferred scanner compatibility.

**How to apply:** Reuse the raw Square customer-reference QR approach. Do not generalise the iPhone POS result to Register or automatic discount correctness without separate tests.

The user subsequently confirmed that scanning the personal QR to assign a customer works on the Square Handheld.

**Why:** The venue's Handheld is a distinct device and POS flow from the iPhone POS app.

**How to apply:** Treat Handheld customer assignment as verified; keep Square Register confirmation separate.

On 24 November 2026, after initially reporting different discount outcomes, the user retested and
confirmed that both the in-app QR and Apple Wallet pass assign the customer and apply the expected
discount on Square Handheld. No code fix was made between the report and the successful retest.

**Why:** Successful identification alone does not establish correct discount behaviour.

**How to apply:** Treat both Handheld scan flows as user-confirmed. Do not infer the cause of the earlier discrepancy or generalise this result to Square Register.

Square can resolve a historical customer ID to a surviving customer with a different ID.

**Why:** A live pilot lookup returned a different canonical ID while exact email search confirmed one matching profile. Treating any ID difference as a new customer would risk duplicates.

**How to apply:** Compare the returned canonical identity and verified email before provisioning; never overwrite unrelated reference IDs or reassign records from a name match. Personal till QR codes are static identification, not authentication or proof of age.
