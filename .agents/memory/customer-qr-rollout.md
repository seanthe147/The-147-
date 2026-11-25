---
name: Customer QR rollout policy
description: Approved customer QR cohorts and the distinction between Square customer groups and staff portal accounts.
---

The user approved an intermediate rollout to customers in Square's VIP and Staff customer groups,
in addition to the existing pilot. Staff-portal roles or credentials alone must not grant customer QR access.
The user selected “Use Square VIP and Staff groups” on 24 November 2026.

**Why:** The venue wants a controlled expansion before access is made available to all customers.
Identifying an employee in the staff portal does not establish which customer record should receive
a personal till identifier or prove membership of a Square discount group.

**How to apply:** Use verified customer-account ownership and the actual mapped Square customer
groups for eligibility. Keep general customer rollout separate and preserve the existing pilot reference.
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

Treat backend cohort activation separately from native dependency maintenance when installed apps
already support the QR endpoints and controls.

**Why:** A project-wide Expo patch recommendation blocked task sign-off even though expanding
server-side eligibility introduced no new native dependency. Production still needed the QR
reservation schema through Publish; a new native build alone would not enable that backend.

**How to apply:** Verify the live backend configuration and reservation schema, use the normal
Publish flow for production schema changes, and clearly distinguish overall validation status from
the requirements for activating a backend-only cohort change. Never assume older apps have QR UI.
