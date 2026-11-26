---
name: Customer QR rollout policy
description: Approved customer QR cohorts and the distinction between Square customer groups and staff portal accounts.
---

The user subsequently requested general access for all signed-in, verified customers, including
non-members. General access must remain an explicit operator activation, not an automatic
development or release side effect. Preserve the existing pilot code and saved Wallet passes.
The earlier VIP/Staff cohort remains the default until that activation is approved.

**Why:** The venue wants customers to set up their own identification without staff preparing every
account, while retaining a controlled release and a way to pause expansion.
Identifying an employee in the staff portal does not establish which customer record should receive
a personal till identifier or prove membership of a Square discount group.

**How to apply:** Use verified customer-account ownership for general access; actual mapped Square
groups govern the earlier restricted cohort and financial benefits, not general QR eligibility.
Do not change membership groups or discount rules simply to make a customer eligible for QR setup.

Individually approved QR-only testers can be admitted outside those Square groups, without replacing
the original pilot or granting any membership benefits.

**Why:** The venue requested another named test account which had a verified app account and a
unique matching Square record but was not in either rollout group. Changing its group would have
changed financial benefits without authorisation.

**How to apply:** Require explicit venue approval, pin both the app customer identity and the
canonical Square identity in server-owned configuration, and recheck verified email ownership.
Never put names, email addresses or real account identifiers in this memory. Do not label test-only
access as VIP/Staff membership; Square remains authoritative for discounts.

When an approved QR-only tester has duplicate Square profiles with the same verified email, resolve
the tester through its pinned Square identity rather than an ambiguous email search.

**Why:** Exact-email search correctly rejects duplicate Square records, but an operator-approved
tester can still use the profile already associated with their active membership without changing
either Square profile or granting group benefits.

**How to apply:** Keep the profile pin scoped to the approved app customer, fetch only that Square
profile, and verify its exact email before QR access. Preserve any existing app-level Square link;
do not merge records, alter groups, or change billing links as part of QR-only access.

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

**How to apply:** Explain that eligible VIP/Staff customers can set up their own code once. Do not
describe QR scans as repeated email lookups or treat the QR itself as proof of membership benefits.

The app should recheck QR eligibility when returning to the foreground, not only after sign-in or a
screen remount.

**Why:** The venue observed an eligible customer only seeing the QR option after signing out and in,
which clears cached eligibility state.

**How to apply:** Keep the customer QR queries stale immediately and opt them into native app-focus
refetch; don't make logout/login the recovery path for normal eligibility changes.
