# Personal customer till QR pilot

The signed-in Account screen contains a locally rendered personal QR. The server
enables only the account reserved in `CUSTOMER_TILL_PILOT`. This is separate from
the public app-download QR.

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
path only; it is not a Square Register result. Discounts were not reported tested.
Square Register and Square Handheld remain untested.

## Remaining physical tests

1. Open the pilot QR image on a phone.
2. On Square Register, open a test sale, choose **Add customer**, then customer
   scanning. Scan the phone screen and confirm the expected customer is attached.
3. Repeat on Square Handheld from customer search; enable its **Scanning for
   screens** option if needed. Record the POS mode and result. A working item
   barcode scanner alone does not prove customer lookup is supported.
4. Do not take a payment. Check any expected existing discounts and exclusions,
   then discard the test sale.

The pilot is not fully accepted until these hardware results are recorded.
Broader customer rollout remains disabled.
