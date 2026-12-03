# Public content sources

- Address, visible phone number and email: [The 147 contact page](https://www.the147.co.uk/blank-2), verified 3 December 2026. Use the visible business address (Stadium Mills, Stadium Road, Bradford, BD6 1UP), not the embedded map's conflicting postcode. The visible telephone is 01274 607990; the Wix configuration contains a different number and is not the source.
- Facilities: the existing customer app's About screen and [the venue's snooker page](https://www.the147.co.uk/snooker). Do not reuse sample facts from `test-site` templates. Do not advertise six bookable pool tables: only five remain bookable.
- Opening hours: `/api/opening-hours`, the shared manager-edited schedule. Do not copy the Wix hours or hardcode a second timetable.
- Menu: `/api/menu`, including existing Square availability and staff visibility filters. Prices are integer pence. Sold-out items are omitted from the public menu.
- Events: `/api/events`, the same active database/TicketSource feed used by the app. Only dated upcoming public events appear. Provider errors must not become invented listings.
- Membership: the same active, visible plans, canonical benefits and billing policy as `/api/membership/plans`. No hardcoded plan prices.

The standalone native/static server reads public feeds through the co-deployed API server on its declared internal port 8080. Visitor cookies and credentials are never forwarded. Failed dynamic sections show an explicit unavailability message with HTTP 503 and no indexing; empty feeds show a truthful empty state.
