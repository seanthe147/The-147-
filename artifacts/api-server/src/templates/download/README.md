# Customer app download QR

Permanent encoded URL: https://the147bradford.replit.app/api/download

Manual store selection: https://the147bradford.replit.app/api/download?manual=1

The existing artifact `/api` proxy covers the endpoint and QR downloads;
no new proxy entry or native app release is required.

Generate from the API artifact: `node generate-app-qr.mjs`.
Test: `node --experimental-strip-types --test src/app-download.test.ts`.
Both files are small deployment assets, intentionally retained in source control.
PNG uses 48 pixels per module, black on white, four-module quiet zone and
high error correction. SVG scales without loss.

Keep the URL and domain working after printing. Change the fixed store
destinations in `src/app-download.ts`, not the printed URL. No redirect query
parameters, login, tracking cookies or third-party QR service are used.

Verified public listings on 18 November 2026:
- Apple: https://apps.apple.com/gb/app/the-147/id6760673771
- Google: https://play.google.com/store/apps/details?id=com.the147bradford.venue

The older Apple ID in the reused public template returned a missing page.
The download handler substitutes the verified customer listing.

Before printing: publish the backend, confirm the public URL no longer returns
404, and scan a sample print using iPhone and Android cameras. Keep the white
border intact; start at 35mm square and increase for distance viewing.
Local HTTP, proxy routing and PNG/SVG decoding tests do not prove camera behaviour.
