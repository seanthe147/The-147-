---
name: Square till hardware
description: Venue hardware confirmed for customer identification planning.
---

The user confirmed that the venue uses Square Handheld and Square Register.

The Register uses Square Restaurant POS with a cash drawer and printer, as
reported by the user. The user subsequently confirmed: "The scanner with register
is working perfect." This supersedes the earlier report of no external scanner.
The user clarified that this is "the zebra scanner you recommended." The
recommended candidate below was the Zebra DS9308 USB kit; the precise model/kit
has not been independently read from the installed device. Register generation
and POS version have not been established.

**Why:** This is the user's confirmation from their physical Register, not an
inference from accessory specifications or a browser simulation.

**How to apply:** Treat the venue's Register scanner setup as user-confirmed
working. Do not infer a scanner model, automatic discounts or age verification
from this confirmation.

The user clarified they have not tested the Honeywell Xenon 1900g. Square's UK
accessory list appears to mark Xenon 1900 USB as Register-compatible, but a
Square Community thread reports Xenon 1900 issues with Square POS/Stand and
second-hand Windows-only advice from Honeywell. The reports do not establish
compatibility with Register or customer QR lookup.

The strongest researched demo candidate is Zebra DS9308 USB kit
DS9308-SR4U2100AZE: a Square seller reported that exact kit working with Register,
and Zebra documents 2D/QR and phone-display scanning. This is anecdotal, item
scanning only, and not venue/customer-lookup verification; Square's UK list
currently checked does not include the model, and another user reported an
unsupported accessory notification for an unspecified DS9308.

**Why:** General accessory compatibility does not establish that a scanner can
connect to the specific host and route phone-screen customer reference QR scans
into Restaurant POS customer search; reports may also concern a different Square
device or interface. Still, exact-model Register reports plus manufacturer
phone-screen QR capability make a loan/demo candidate more useful than a generic
accessory-list match alone.

**How to apply:** Ask Square to confirm the exact candidate and Restaurant
customer-search workflow; obtain operator approval for a loan/demo or returnable
trial, then complete a no-payment customer-lookup pilot before purchase or rollout.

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

Several historical Square IDs, including separate app and cached membership
links, can resolve to the same surviving profile after consolidation. A
matching surviving profile does not by itself make relinking safe if multiple
app accounts share the old Square or Rewards ownership.

**Why:** Read-only investigation found canonical Square resolution explained
apparently inconsistent app/membership IDs, while duplicate app ownership still
required separate review.

**How to apply:** Check canonical resolution for every affected ID, mapped groups,
Rewards ownership and competing app accounts before proposing a correction.
Do not create a replacement customer or clear identity safeguards to work around
a merged-ID conflict.
