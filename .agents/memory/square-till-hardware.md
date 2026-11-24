---
name: Square till hardware
description: Venue hardware confirmed for customer identification planning.
---

The user confirmed that the venue uses Square Handheld and Square Register.

**Why:** Customer QR identification needs to work on the actual tills, not just generic iPad POS.

**How to apply:** Verify customer-search scanning on both device types before promising compatibility. Handheld QR-reading capability alone does not prove customer-reference lookup support in the configured POS mode.

Square can resolve a historical customer ID to a surviving customer with a different ID.

**Why:** A live pilot lookup returned a different canonical ID while exact email search confirmed one matching profile. Treating any ID difference as a new customer would risk duplicates.

**How to apply:** Compare the returned canonical identity and verified email before provisioning; never overwrite unrelated reference IDs or reassign records from a name match. Personal till QR codes are static identification, not authentication or proof of age.
