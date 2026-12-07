import type { Express } from "express";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DOWNLOAD_URL = "https://the147bradford.replit.app/api/download";
export const APPLE_STORE = "https://apps.apple.com/gb/app/the-147/id6760673771";
export const GOOGLE_STORE = "https://play.google.com/store/apps/details?id=com.the147bradford.venue";

export function registerAppDownload(app: Express, template: string, assetDirectory: string) {
  app.get("/api/download", (req, res) => {
    res.set("Cache-Control", "private, no-store, max-age=0");
    res.set("Pragma", "no-cache");
    res.vary("User-Agent");
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    res.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
    const manual = req.query.manual === "1";
    const ua = req.get("user-agent") || "";
    if (!manual && /iPhone|iPad|iPod/i.test(ua)) return res.redirect(302, APPLE_STORE);
    if (!manual && /Android/i.test(ua)) return res.redirect(302, GOOGLE_STORE);
    let html = template
      .replaceAll("https://apps.apple.com/gb/app/the-147/id6737497199", APPLE_STORE)
      .replaceAll("META_TITLE_PLACEHOLDER", "Download The 147 app")
      .replaceAll("META_DESCRIPTION_PLACEHOLDER", "Book tables, order food and drinks, and manage your membership with The 147.")
      .replaceAll("CANONICAL_URL_PLACEHOLDER", DOWNLOAD_URL)
      .replaceAll("BRAND_ASSET_BASE_URL_PLACEHOLDER", `${new URL(DOWNLOAD_URL).origin}/assets/brand`)
      .replaceAll("STRUCTURED_DATA_PLACEHOLDER", "{}")
      .replaceAll("PUBLIC_HEADER_PLACEHOLDER", "")
      .replaceAll("PUBLIC_FOOTER_PLACEHOLDER", "")
      .replaceAll("CONTENT_HTML_PLACEHOLDER", "")
      .replaceAll("BODY_HEADLINE_PLACEHOLDER", "The 147, on your phone")
      .replaceAll("BODY_DESCRIPTION_PLACEHOLDER", "Book your table, order food and drinks, and manage your membership. Choose your app store below.")
      .replaceAll("BASE_URL_PLACEHOLDER", "https://the147bradford.replit.app");
    // iPadOS desktop mode presents a Mac user agent. Touch capability is a
    // client-only hint; manual=1 always disables automatic redirection.
    if (!manual) html = html.replace("</body>", `<script>
      if (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) {
        location.replace(${JSON.stringify(APPLE_STORE)});
      }
    </script></body>`);
    res.type("html").send(html);
  });
  for (const extension of ["png", "svg"]) {
    app.get(`/api/download/qr.${extension}`, (_req, res) => {
      res.set("Cache-Control", "no-store");
      res.set("Content-Disposition", `attachment; filename="the-147-app-qr.${extension}"`);
      res.type(extension).send(readFileSync(join(assetDirectory, `the-147-app-qr.${extension}`)));
    });
  }
}
