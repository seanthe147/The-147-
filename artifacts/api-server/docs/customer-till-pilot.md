# Personal customer till QR pilot

The signed-in Account screen contains a locally rendered personal QR. This document
records the original single-account pilot and the physical till checks. Current
cohort controls are documented in [customer-wallet-pass.md](customer-wallet-pass.md);
do not infer current eligibility from the original pilot description below.
The personal QR is separate from the public app-download QR.

## Safety and operation

- The server configuration reserves one internal customer identity, canonical
  Square identity and opaque reference before any Square update. Preserve that
  reservation across releases and retries. It is intentionally a single-account
  pilot, not a general customer provisioning store.
- Each request requires the normal verified customer session. The server checks
  its configured internal ID, the existing Square link (including merged aliases),
  and matching verified email. Request bodies cannot select another account.
- GET is read-only. POST can populate a missing reference using Square's customer
  version. A competing profile edit cannot be silently overwritten.
- Existing unrelated references and reference collisions block provisioning.
  An uncertain update is recovered by reading, not creating a new code/customer.
- The QR is the exact raw Square reference ID. No email, membership claims,
  URL, payment credential or discount entitlement is encoded.
- Neither endpoint calls payment, membership or group-mutation APIs.
- Removing the configuration disables the app feature, but does not invalidate a
  previously copied static QR in Square. Revocation requires a separate authorised
  Square reference change; never advertise this as secure identity.

## Release and verification

The authorised live Square reference was provisioned and read back, with customer
groups unchanged. The development database does not contain the pilot app account.
Do not copy production customers/sessions into development just to preview it.

Backend and app changes must be released separately; republishing only the backend
does not replace an installed App Store app. No release or store submission was
performed for this work. No new native module was added; QR rendering uses the
existing react-native-svg installation, but compatibility with any installed
binary/OTA channel has not been established.

Automated core tests cover disabled/non-pilot access, identity conflicts, merged
aliases, reference conflicts, repeated/concurrent provisioning, timeouts and QR
decoding. Both live development endpoints reject unauthenticated requests.
Type checks and API build pass. The anonymous Account screen loads; the signed-in
QR card has not been browser-tested. Existing Expo dependency-check warnings
remain outside this change.

## Physical test results

On 24 November 2026, the user reported that scanning the pilot QR in the
**Square POS app on iPhone added the customer**. This confirms that device/app
path only; it is not a Square Register result.

The user subsequently confirmed customer assignment on Square Handheld. On
24 November 2026, the user retested and confirmed that both the in-app QR and
Apple Wallet pass assigned the customer and applied the expected discount on
Handheld. This does not establish every item exclusion or Register compatibility.

## Square Register rollout — UNVERIFIED / blocked on venue hardware

No Register customer-search scan, discount check or venue-wide rollout has been
reported. The user confirmed Square Restaurant POS on Square Register, with a
cash drawer and printer, and now reports that a Zebra DS9308 has been ordered.
The exact part number, Register generation and installed POS version remain
unconfirmed, and the scanner has not yet been physically tested. Ordering the
scanner does not establish that it routes phone QR codes into customer lookup.
Do not tell staff that Register QR lookup is supported yet.

### Square's published guidance (not venue verification)

Square's UK [customer QR guide](https://squareup.com/help/gb/en/article/7387-identify-customers-at-your-counter-with-qr-codes)
says QR/barcode scanning is automatically enabled for Square for Restaurants and
Retail accounts. For physical scanners it requires a supported scanner that can
read QR codes on screens, and recommends testing screen reading. The guide
describes reference-ID customer lookup and automatic customer-group discounts.
Do not follow its reference-editing/import instructions for this pilot: the
existing customer QR and reference must remain unchanged.

Square's UK [scanner connection guide](https://squareup.com/help/gb/en/article/5143-bar-code-scanners-with-square-point-of-sale)
lists USB scanners for Register and limits Bluetooth scanners to iPads/iPhones.
Its USB setup is to open POS and connect the scanner to the Square hardware hub,
then check the accessory notification. Preserve the existing printer/cash-drawer
connections; do not disconnect working peripherals to make space during service.

The UK [accessory compatibility list](https://squareup.com/gb/en/compatibility/accessories/barcode-scanners)
lists Zebra (Symbol) DS6707 USB and Honeywell Xenon 1900 USB as Register
accessories. This is not proof of customer-QR workflow compatibility. The user
clarified they have not tested the Xenon 1900g; their concern came from a Google
search. The currently checked Square UK accessory list appears to mark the
Xenon 1900 USB as Register-compatible.

A [Square Community thread](https://community.squareup.com/t5/Payments-Troubleshooting/Honeywell-Xenon-1900/td-p/335066)
reports trouble using the Xenon 1900 with Square POS. A Square moderator says it
is on the compatible list, while a later seller reports that Honeywell told them
it only worked in a Windows environment and it did not work with their Square
Stand/iPad. This is a reported issue, not an official Square Register
incompatibility notice or a test of this venue's Restaurant POS customer lookup.
Reconcile the exact hardware/USB variant and host requirements with Square and
Honeywell before drawing a compatibility conclusion. Do not recommend purchase
based on the accessory list alone. The user reports ordering a DS9308; confirm
the exact part number when it arrives. No scanner is venue-verified. Confirm
screen QR support, customer-lookup routing and venue configuration before
claiming support.

A separate [Square Community report about the Zebra DS6707](https://community.squareup.com/t5/Payments-Troubleshooting/DS6707-Barcode-reader-is-not-capatable-with-Square-app-on/td-p/795830)
describes USB input acting like a keyboard on Android instead of automatically
adding an item. That is a different host/POS flow and does not establish Register
compatibility or incompatibility, but further illustrates why the compatibility
table alone is insufficient. The DS9308 below is the preferred **pilot
candidate**, not a verified venue setup.

### Recommended pilot candidate (not a verified venue setup)

The strongest researched **pilot candidate** is the corded USB
**Zebra DS9308 1D/2D presentation scanner**, UK kit part number
`DS9308-SR4U2100AZE`. In a [Square Community report](https://community.squareup.com/t5/Online-Store/Tested-Barcode-Scanners/m-p/283330),
a seller identified that exact kit and said it had worked on their Square
Register for over two months. A separate Square seller reported a DS9308 working
with Register, and a Square community moderator later stated DS9308 was
compatible. These are reports of scanner/Register and item-barcode operation,
not this venue's customer lookup or discount flow; another user in the same
thread reported an unspecified DS9308 was rejected as an unsupported accessory.

Zebra's [DS9308 product reference guide](https://www.zebra.com/content/dam/support-dam/en/documentation/unrestricted/guide/product/ds9308-prg-en.pdf)
documents QR decoding and a **Mobile Phone/Display Mode** that improves reads
from phones and electronic displays, including an enhanced hands-free mode. That
matches the phone-screen QR requirement better than the 1D scanner models. It is
also a counter presentation scanner. The exact UK kit has not been tested here,
and the UK Square accessories table currently checked does not list it. The user
reports that a DS9308 has been ordered; record its exact SKU on arrival. A
successful Register scan into item lookup still does not prove customer QR
attachment; complete the no-payment pilot below. If the delivered SKU differs
from `DS9308-SR4U2100AZE`, recheck its specifications and support.

No customer scan control or successful Register customer attachment has been
reported. Do not make a visible camera scan icon a prerequisite for testing a
supported physical scanner from customer search.

If the ordered scanner's exact setup is uncertain, ask Square:

> We use Square Register running Square for Restaurants in the UK, with a receipt
> printer and cash drawer. We have ordered a Zebra DS9308 USB scanner
> (exact part number: [confirm on receipt]). Does this exact variant support
> scanning a customer reference-ID QR from a phone screen into
> Add customer/customer search, rather than item lookup? Please
> confirm Register-generation/POS-version requirements, USB setup alongside our
> existing peripherals, and the customer-search scan steps.

Record any Square response, but do not treat it as a substitute for the
no-payment pilot below. Do not infer support or incompatibility from general
accessory-list entries.

### Establish the scan path at one Register

1. Record the Register model/generation, venue till label, POS app/version and
   operating mode. Record any connected scanner's exact make/model, connection
   type and relevant settings; otherwise record **no external scanner**.
2. In an empty test sale, open **Add customer** / customer search. Record the actual
   menu labels and whether a customer-scanning control is present. Do not assume
   the Register has the iPhone or Handheld camera workflow.
3. If a customer scanner is available, try the existing QR displayed on a phone.
   Observe whether it attaches the expected existing customer. A beep, decoded
   text, product search, item added to basket or payment QR screen is **not** a pass.
4. If no customer-scanning path exists, stop and record the screen/mode and any
   message. Ask Square to confirm customer-reference QR lookup for that exact
   Register generation, UK POS mode and version, including any required settings
   and exact supported external 2D scanner/connection. Generic “QR capable” or
   item-barcode compatibility is insufficient; phone-screen reading and routing
   into customer lookup both need confirmation.
5. Do not buy hardware or change POS mode/configuration to experiment without
   operator approval. A Square recommendation is a candidate for approval and a
   real-device pilot, not a verified venue setup.

### No-payment pilot and acceptance

Use an approved account with an existing QR and existing membership/discount
rules. Do not invoke code setup, create/edit customers, change references/groups,
alter discount rules, redeem points or take payment for this test.

1. Before scanning, establish the expected existing customer and discount rules
   read-only. Choose an ordinary eligible item and an item already excluded by the
   venue's rules. Record expected line prices/discounts, quantities and any rule
   conditions. If no suitable exclusion exists, record that gap rather than
   creating a rule for the test.
2. Open a test sale and add those items. From customer search, scan the existing
   in-app QR. Confirm the attached profile is the intended customer, not merely a
   matching display name; use existing profile details privately without editing.
3. Confirm the existing customer-group discount applies to the eligible line and
   the excluded line stays undiscounted. Check both line amounts and sale total.
   Do not manually apply a discount to make a failed automatic rule appear to pass.
4. Discard the sale without entering checkout or charging. Confirm the basket is
   cleared. If testing an existing Wallet QR as well, use a separate fresh sale
   and record its result separately; do not infer it passed from the in-app scan.
5. Stop on a wrong customer, unexpected discount or item-scanner routing. Record
   the failure and leave Register support unverified. Do not repair live data.

Keep personal details, raw QR values, screenshots of codes and customer identifiers
out of this repository. Compare identity privately at the till.

### Register evidence record

Replace **Not recorded** only with observed results; a planned check is not a pass.

| Field | Observed result |
| --- | --- |
| Test date/time (Europe/London), tester role and till label | Not recorded |
| Register model/generation; POS app/version/mode | User-reported Square Register running Square Restaurant POS; generation and POS version not recorded |
| Other connected peripherals | User-reported cash drawer and printer; these do not establish a customer QR scan path |
| Scanner exact make/model, connection and settings, or none | User reports Zebra DS9308 ordered; exact SKU, receipt and setup not yet recorded |
| Phone OS, app version/build; in-app QR or existing Wallet pass | Not recorded |
| Customer-search menu sequence and scan control | Not recorded |
| Correct existing customer attached, checked privately | Not recorded |
| Eligible item: expected vs actual discount and line amount | Not recorded |
| Excluded item: expected vs actual discount and line amount | Not recorded |
| Expected vs actual sale total | Not recorded |
| Sale discarded; no payment or customer/rule changes | Not recorded |
| Failure/unsupported condition; Square advice/reference if needed | No physical scanner test; customer lookup and discount behavior are unverified |
| Next required approved configuration/hardware or retest | When scanner arrives, record exact SKU and Register/POS version, then run the no-payment pilot and verify customer lookup, eligible discount and exclusions |
| Pilot decision | **UNVERIFIED — do not roll out** |

### Rollout and staff operation

Only after the pilot passes, record the exact verified setup and actual menu
sequence above. For each remaining Register, match that setup and repeat customer
attachment, eligible/excluded item checks and sale discard before staff use it.
A different model, POS mode or scanner needs its own verification.

| Venue till label | Register/POS/scanner setup | Correct customer | Discount/exclusion checks | Sale discarded | Tester/date | Supported |
| --- | --- | --- | --- | --- | --- | --- |
| Pilot Register (label not recorded) | User-reported Square Register / Restaurant POS; Zebra DS9308 ordered, exact SKU/test pending | Not tested | Not tested | Not tested | Not recorded | **No — unverified** |

Add one row per remaining Register after the venue inventory is known. Do not
mark venue-wide rollout complete while any intended Register lacks a passing row.
If a scanner is required, record its exact model and Square's setup instructions
for purchase approval; no purchase is authorised by this guide.

On a verified Register only: open a sale, follow the recorded **Add customer**
scan sequence, check the attached customer and automatic discounts, then continue
the normal sale. Scanning identifies an account; it does not authenticate the
holder, prove age or grant membership. A printed Wallet membership label is not
authority to override Square's current rules.

On an unverified/unsupported Register, use the venue's existing manual customer
lookup procedure or the already verified Handheld flow. Do not scan into item
entry, create duplicate profiles, edit references/groups or manually grant a
benefit solely because a QR or Wallet label is shown.
