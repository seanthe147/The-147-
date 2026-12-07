import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_POLICY_PAGES, PUBLIC_INDEXABLE_PAGES, publicSitemap } from "./public-pages.ts";

test("API sitemap covers canonical membership and every registered public policy", () => {
  const expected = ["/membership", "/privacy-policy", "/terms", "/gdpr-rights", "/cookie-policy", "/cancellation-policy"];
  assert.deepEqual(PUBLIC_INDEXABLE_PAGES.map(page => page.path), expected);
  const xml = publicSitemap("https://venue.example.com/");
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(locations, expected.map(path => "https://venue.example.com" + path));
  assert.equal(new Set(locations).size, expected.length);
  assert.doesNotMatch(xml, /<lastmod|staff|widget|checkout|reset-password|download|preview/);
  assert.equal(xml, publicSitemap("https://venue.example.com"));
  assert.match(publicSitemap("https://venue.example.com/a&b"), /a&amp;b\/membership/);
});

test("listed policy templates exist and declare matching indexable canonicals", () => {
  for (const page of PUBLIC_POLICY_PAGES) {
    const html = readFileSync(new URL(`./templates/${page.template}`, import.meta.url), "utf8");
    assert.ok(html.includes(`href="{{BASE_URL}}${page.path}"`), page.path);
    assert.doesNotMatch(html, /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i);
  }
  const index = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  assert.match(index, /for \(const page of PUBLIC_POLICY_PAGES\)/);
  assert.match(index, /app\.get\(page\.path/);
  const routes = readFileSync(new URL("./routes/routes.ts", import.meta.url), "utf8");
  assert.match(routes, /send\(publicSitemap\(getPublicAppOrigin\(\)\)\)/);
});
