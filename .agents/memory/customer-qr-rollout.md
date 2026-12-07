---
name: Customer QR rollout policy
description: Approved customer QR cohorts and the distinction between Square customer groups and staff portal accounts.
---

Customer QR access requires a verified app account and either an active membership or enrollment
in the active Square Loyalty programme. Active membership includes a current local subscription
or membership in an active Square customer group mapped to a membership plan. QR-only test-account
entries and verified account status alone do not grant access.

**Why:** The venue now wants QR access limited to customers who have opted into Rewards or hold a
membership; earlier approval for all verified accounts was superseded.

**How to apply:** Check active membership and active-programme Loyalty status on the server before
app QR reads, setup, or new Wallet downloads. Do not alter member groups or discounts to create QR
eligibility. Keep previously issued QR references and Wallet passes unchanged unless the user
separately approves revocation.

Group-synced membership rows are cached identity metadata, not an independent
membership entitlement.

**Why:** A cached active row can outlive removal from its Square group and
incorrectly bypass a fresh group denial. Local membership proof must also respect
cancellation and paid-through validity; calendar dates use the venue business date.

**How to apply:** Require a current mapped-group result for group-derived
membership. Only an independently valid local membership or active-programme
Rewards enrollment may qualify after the group check denies access.

Treat backend cohort activation separately from native dependency maintenance when installed apps
already support the QR endpoints and controls.

**Why:** A project-wide Expo patch recommendation blocked task sign-off even though expanding
server-side eligibility introduced no new native dependency. Production still needed the QR
reservation schema through Publish; a new native build alone would not enable that backend.

**How to apply:** Verify the live backend configuration and reservation schema, use the normal
Publish flow for production schema changes, and clearly distinguish overall validation status from
the requirements for activating a backend-only cohort change. Never assume older apps have QR UI.

Durable customer-creation coordination must cover every feature that can create or link a Square
profile, not just simultaneous QR requests.

**Why:** Verification enrollment and membership signup can both observe an empty Square search
while QR creation is in flight. Separate feature-specific keys still allow duplicate identities and
can leave the customer's billing and QR attached to different profiles.

**How to apply:** Share one account-level creation intent across these features, preserve established
customer/membership/QR ownership, prevent unconditional link replacement and test both interleaving
orders. No Square calls may run inside the reservation's database lock.

QR onboarding uses a verified exact-email match once; after customer setup, the unique Square
reference on the profile is what till scans use. The QR identifies the customer, while Square groups
remain authoritative for discounts.

**Why:** The user confirmed this distinction as the intended customer and staff workflow.

**How to apply:** Explain that eligible members and Loyalty-enrolled customers can set up their own
code once. Do not describe QR scans as repeated email lookups or treat the QR itself as proof of
membership benefits.

The app should recheck QR eligibility when returning to the foreground, not only after sign-in or a
screen remount.

**Why:** The venue observed an eligible customer only seeing the QR option after signing out and in,
which clears cached eligibility state.

**How to apply:** Keep the customer QR queries stale immediately and opt them into native app-focus
refetch; don't make logout/login the recovery path for normal eligibility changes.

Kiosk member discounts use the customer's existing till QR to identify the linked account, then
recheck current verification and active plan benefits on the server. The QR itself is not proof of
membership, and a static QR can be copied.

**Why:** The venue chose scanning a member QR instead of matching an unverified phone number at the
kiosk. Discount eligibility still needs to follow the account's current membership.

**How to apply:** Never accept a discount percentage or customer identity from kiosk input. Revalidate
the exact QR-to-Square mapping and current eligible plan at lookup and checkout; tell kiosk users that
the QR identifies their account but can be copied.

Kiosk QR scans must assign every eligible customer to the transaction, including
Rewards-only customers and members without a food/drink discount.

**Why:** The owner explicitly requested “all eligible customers” so they can
earn points and receive any relevant discounts, not merely pass a member
discount lookup. They clarified that customer accounts already display QR
codes: the missing rollout is kiosk scanning and sale association, not broader
customer-app QR issuance.

**How to apply:** Keep the approved membership-or-Rewards cohort restriction.
Resolve transaction ownership on the server independently of discount
entitlement. Award applicable points only for confirmed qualifying purchases;
do not auto-enroll members in Rewards or spend their points without consent.
