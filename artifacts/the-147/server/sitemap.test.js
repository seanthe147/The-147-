const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPublicServer } = require("./serve");

test("public sitemap includes the homepage and existing routes without invented modification dates", async () => {
  const server = createPublicServer(async () => {
    assert.fail("Sitemap generation must not depend on public content feeds");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${origin}/sitemap.xml`, {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "public.example.com",
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/xml; charset=utf-8");
    const xml = await response.text();
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
    assert.match(xml, /<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
    const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
    assert.equal(locations.filter(url => url === "https://public.example.com/").length, 1);
    for (const route of ["/book", "/membership", "/events", "/order", "/loyalty", "/about", "/contact", "/rewards"]) {
      assert.ok(locations.includes(`https://public.example.com${route}`), `Missing ${route}`);
    }
    assert.equal(new Set(locations).size, locations.length);
    assert.doesNotMatch(xml, /<lastmod\b/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
