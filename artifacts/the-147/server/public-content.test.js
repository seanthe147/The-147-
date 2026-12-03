const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createPublicServer } = require("./serve");
const { loadContent, events, menu, venueSchema, jsonLd } = require("./public-content");

async function withServer(read, run) {
  const server = createPublicServer(read);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
const schedule = { days: [{ day: "Monday", hours: "11:00am - 10:00pm" }] };
test("homepage and contact have readable business information without scripts", async () => {
  await withServer(async endpoint => { assert.equal(endpoint, "/api/opening-hours"); return schedule; }, async origin => {
    for (const route of ["/", "/contact", "/about"]) {
      const response = await fetch(origin + route);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /Stadium Mills, Stadium Road/);
      assert.match(html, /BD6 1UP/);
      assert.match(html, /tel:\+441274607990/);
      assert.match(html, /mailto:info@the147.co.uk/);
      assert.match(html, /11:00am - 10:00pm/);
      assert.match(html, /id6760673771/);
      assert.doesNotMatch(html, /Expo Go|exps:|PLACEHOLDER|147 Example Street/);
      assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
      assert.match(html, /rel="canonical"/);
      assert.match(html, /application\/ld\+json/);
      for (const path of ["/book", "/membership", "/order", "/events", "/contact"]) assert.ok(html.includes(`href="https://127.0.0.1:${new URL(origin).port}${path}"`));
    }
  });
});
test("menu HTML uses filtered public prices and subcategories, escapes content and excludes sold out", async () => {
  const data = [{name:"Food & drink",items:[{name:'Toast <script>',price:350,description:"Fresh bread"},{name:"Unavailable",price:999,soldOut:true}],subcategories:[{name:"Sides",items:[{name:"Chips",price:200,variationName:"Large"}]}]}];
  const content = menu(data);
  assert.match(content,/£3\.50/);
  assert.match(content,/Toast &lt;script&gt;/);
  assert.match(content,/Large/);
  assert.doesNotMatch(content,/Unavailable/);
  await withServer(async endpoint => {assert.equal(endpoint,"/api/menu");return data;}, async origin => {
    const response = await fetch(origin+"/order"); assert.equal(response.status,200);
    assert.match(await response.text(),/Chips/);
  });
});
test("events show upcoming active dates with UK times, not past or private listings", () => {
  const html = events([
    {title:"Past",date:"2026-12-01"},{title:"Hidden",date:"2026-12-05",active:false},
    {title:"Open & friendly",date:"2026-12-06",time:"19:30",description:'<p>Join us</p>'},
  ],new Date("2026-12-03T12:00:00Z"));
  assert.match(html,/Open &amp; friendly/); assert.match(html,/6 December 2026/); assert.match(html,/7:30 pm/);
  assert.doesNotMatch(html,/Past|Hidden|<p><p>/);
});
test("empty and failed public feeds are explicit; failed pages are not indexable", async () => {
  assert.match((await loadContent("/events","",async()=>[])).content,/No upcoming dated/);
  assert.match((await loadContent("/order","",async()=>[])).content,/No menu items/);
  await withServer(async()=>{throw new Error("offline");}, async origin => {
    for (const route of ["/","/events","/order","/contact"]) {
      const response=await fetch(origin+route);
      assert.equal(response.status,503); assert.equal(response.headers.get("x-robots-tag"),"noindex");
      assert.match(await response.text(),/temporarily unavailable/);
    }
  });
});
test("structured data describes verified business facts and cannot terminate a script", () => {
  assert.equal(venueSchema("https://example.com/").address.postalCode,"BD6 1UP");
  assert.doesNotMatch(jsonLd({name:"</script><script>alert(1)</script>"}), /<\/script>/);
});
