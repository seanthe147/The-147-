const { test } = require("node:test");
const assert = require("node:assert/strict");
// Node runs test files in isolated processes: exercise a subpath deployment.
process.env.BASE_PATH = "/venue";
const { createPublicServer } = require("./serve");

test("every public page has shared navigation, contextual links and subpath-safe discovery", async () => {
  const server = createPublicServer(async endpoint => endpoint === "/api/opening-hours" ? { days: [] } : []);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { "x-forwarded-proto": "https", "x-forwarded-host": "venue.example.com" };
  try {
    const core = ["/book", "/membership", "/order", "/events", "/about", "/contact"];
    for (const route of ["/", ...core, "/loyalty", "/rewards"]) {
      const response = await fetch(`${origin}/venue${route}`, { headers });
      assert.equal(response.status, 200, route);
      const html = await response.text();
      for (const tag of ["header", "footer"]) {
        const block = html.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`));
        assert.ok(block, `${route}: missing ${tag}`);
        for (const target of ["/", ...core]) {
          assert.ok(block[1].includes(`href="https://venue.example.com/venue${target}"`), `${route}: missing ${tag} link to ${target}`);
        }
        assert.doesNotMatch(block[1], /href="[^"]*\/(?:staff|api|kiosk|account|checkout|widget)(?:[/"?])/);
      }
      assert.doesNotMatch(html, /PLACEHOLDER/);
      if (["/book", "/membership", "/order", "/events", "/contact"].includes(route)) {
        assert.match(html, /aria-label="Related pages"/);
      }
    }
    const xml = await (await fetch(`${origin}/venue/sitemap.xml`, { headers })).text();
    const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
    assert.equal(locations.length, 9);
    assert.equal(new Set(locations).size, 9);
    assert.ok(locations.includes("https://venue.example.com/venue/"));
    for (const target of core) assert.ok(locations.includes(`https://venue.example.com/venue${target}`));
    assert.doesNotMatch(xml, /<lastmod/);
    const robots = await (await fetch(`${origin}/venue/robots.txt`, { headers })).text();
    assert.match(robots, /Sitemap: https:\/\/venue.example.com\/venue\/sitemap.xml/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
