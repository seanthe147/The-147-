# SEO Strategy

## In scope
- Public venue discovery and conversion pages served to anonymous visitors
- Public membership pages and legal/compliance pages
- Public marketing preview pages under `/test-site` for source-detectable usability and sharing, not an expectation that previews should be indexed
- The Expo app's public customer-facing screens for source-detectable accessibility, and their web SEO when exported for web

## Out of scope
- Authenticated customer account areas
- Staff, admin, HR, kiosk, and internal operations surfaces
- Native iOS/Android app store SEO outside the web source code
- Mockup sandbox/design-only routes

## Target audience
- People in and around Bradford looking for snooker, pool, dining, events, memberships, or venue hire
- Existing customers trying to book tables, view memberships, or contact the venue

## Primary keywords
- the 147 bradford
- snooker bradford
- pool bradford
- snooker club bradford
- venue hire bradford
- memberships bradford

## Dismissed categories
- None yet.

## Notes
- This workspace has distinct public HTML serving surfaces: Express serves membership, booking-widget, legal and app-download templates; artifacts/the-147/server/serve.js serves the homepage and explicit public ROUTE_META HTML cards.
- The current Expo build script creates native OTA bundles, not a production public web export. The standalone server must be audited from its actual server/templates HTML rather than assuming it returns the Expo +html.tsx shell. Future web exports should also be checked separately.
- /test-site carries explicit preview noindex rules. At task 409, source contains preview templates and editor models but no public page-serving handlers. Do not treat intentional preview exclusion as an accidental indexation block or unused templates as live SEO pages.
- Public venue information should be readable without installing the app; booking/payment/account transactions may remain app-based.
- No source-visible AI crawler blocks or Cloudflare deployment configuration were established in task 409. robots.txt and llms.txt are explicitly handled by both public servers.
- Public SEO findings must be supported from source code only; no live audit assumptions.

## Current source baseline (task 414)
- Integrated routing sends /membership, /widget, /assets, /api and public legal paths to the API artifact; / and the other venue sections use the standalone server. Evaluate deployed paths through both artifact.toml configurations, not each server in isolation. The publicly routed sitemap is the standalone handler.
- Public venue homepage, facilities/contact, menu and upcoming events now include server-rendered content via public-content.js; /membership renders live public plans in Express before responding. Dynamic-feed failures explicitly return 503/noindex rather than index misleading empty content.
- Custom branded favicon and 1200x630 social card are checked in under artifacts/the-147/public/assets/brand and explicitly served by both HTML-serving surfaces.
