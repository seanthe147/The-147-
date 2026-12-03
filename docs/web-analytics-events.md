# Web analytics events

Replit supplies Umami only on supported published web pages after analytics is
enabled in Publishing settings. Do not add a tracker script, website ID or
analytics credentials. Development and unsupported mobile-artifact pages safely
do nothing when the tracker is absent. Merely opening an Expo app in a browser
does not guarantee Replit-hosted analytics support.

The new instrumentation is web-only. Existing native analytics is unchanged.
No names, contact details, QR contents, member IDs, table numbers, order IDs,
receipt tokens, raw search queries or provider error messages are sent.

## Customer website

New events carry `surface: customer_web`:

| Event | Properties | Meaning |
| --- | --- | --- |
| order_menu_category_selected | level | Category or subcategory tapped; no category contents |
| order_cart_item_added | has_modifiers | Item added, not just viewed |
| venue_contact_opened | location | Contact action from About |
| venue_website_clicked | location | Venue website link tapped |
| legal_document_opened | document | Privacy, terms, GDPR rights, cookies or cancellation link tapped |

Existing `home_navigation_tapped`, `booking_submitted`, `booking_completed`,
`booking_failed`, `order_checkout_started`, `order_checkout_succeeded` and
`order_checkout_failed` remain in place without duplicate instrumentation.

## Kiosk website

All events carry `surface: kiosk_web` and `mode: trial | live`.
Always filter `mode: live` for real ordering metrics.

| Event | Properties | Meaning |
| --- | --- | --- |
| kiosk_session_started | — | Customer started browsing |
| kiosk_opening_hours_opened | — | Weekly hours opened |
| kiosk_cart_item_added | quantity | Item added to basket |
| kiosk_member_login_result | outcome | QR check verified, not eligible or failed |
| kiosk_order_submitted | item_count | Valid submit action initiated |
| kiosk_order_accepted | item_count, terminal_requested | Server accepted order; **not proof of payment** |
| kiosk_order_failed | reason | Terminal unavailable, ordering closed or request failure |
| kiosk_idle_warning_shown | — | Continue prompt appeared |
| kiosk_idle_continued | — | Activity resumed while prompt visible |
| kiosk_idle_session_ended | reason | Timeout or explicit Start over |

There is deliberately no client-side `payment_completed` event: server order
acceptance and a request to the terminal do not prove successful payment.

## Verification

Run both app typechecks and
`node --experimental-strip-types --test artifacts/the-147-kiosk/lib/analytics.test.mjs`.
The focused test checks browser-only delivery, trial/live separation, tracker
absence and tracker exceptions. Actual collection requires an analytics-enabled
supported published website; it cannot be verified from development alone.
