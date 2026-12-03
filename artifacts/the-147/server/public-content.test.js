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

const structuredData = html => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

test("events response includes matching Event JSON-LD, venue, ticket URL and safe text from one feed read", async () => {
  let reads = 0;
  const title = 'Public </script><script>alert("event")</script> & friends';
  await withServer(async endpoint => {
    assert.equal(endpoint, "/api/events");
    reads++;
    return [
      { title: "Past", date: "2000-01-01" },
      { title: "Hidden", date: "2099-12-01", active: false },
      { title: "Undated" },
      { title: "Invalid", date: "2099-02-30" },
      { title, date: "2099-12-01", time: "19:30", description: "<p>Join & enjoy</p>", ticketUrl: "https://tickets.example.com/book?event=1&venue=147" },
      { title: "Summer sold out", date: "2099-07-01", time: "20:15:30", isSoldOut: true },
    ];
  }, async origin => {
    const response = await fetch(origin + "/events", { headers: { "x-forwarded-host": "venue.example.com", "x-forwarded-proto": "https" } });
    assert.equal(response.status, 200);
    const html = await response.text();
    const [venue, summer, winter] = structuredData(html);
    assert.equal(venue["@type"], "SportsActivityLocation");
    assert.equal(summer["@type"], "Event");
    assert.equal(summer.startDate, "2099-07-01T20:15:30+01:00");
    assert.equal(summer.url, "https://venue.example.com/events");
    assert.match(html, /Summer sold out/);
    assert.match(html, /Sold out/);
    assert.equal(winter.name, title);
    assert.equal(winter.startDate, "2099-12-01T19:30:00+00:00");
    assert.equal(winter.description, "Join & enjoy");
    assert.equal(winter.url, "https://tickets.example.com/book?event=1&venue=147");
    assert.deepEqual(winter.location, {
      "@type": "Place", name: venue.name, url: venue.url, address: venue.address,
    });
    assert.equal((html.match(/<article>/g) || []).length, 2);
    assert.doesNotMatch(html, /<script>alert|Past|Hidden|Undated|Invalid/);
    assert.equal(reads, 1);
  });
});

test("event dates respect London DST and omit unknown times and unsafe ticket links", async () => {
  const data = [
    { title: "Before spring change", date: "2099-03-29", time: "00:30" },
    { title: "Spring gap", date: "2099-03-29", time: "01:30" },
    { title: "After spring change", date: "2099-03-29", time: "02:30" },
    { title: "Unknown time", date: "2099-12-01", ticketUrl: "javascript:alert(1)" },
    { title: "Invalid time", date: "2099-12-02", time: "25:99" },
  ];
  const result = await loadContent("/events", "https://venue.example.com/club", async () => data);
  assert.deepEqual(result.structuredEvents.map(e => e.startDate), [
    "2099-03-29T00:30:00+00:00", "2099-03-29", "2099-03-29T02:30:00+01:00",
    "2099-12-01", "2099-12-02",
  ]);
  assert.equal(result.structuredEvents[3].url, "https://venue.example.com/club/events");
  assert.equal(result.structuredEvents[0].location.url, "https://venue.example.com/club/");
});

test("empty, past-only, hidden-only and failed event feeds emit no Event entities", async () => {
  for (const feed of [[], [{ title: "Past", date: "2000-01-01" }], [{ title: "Hidden", date: "2099-12-01", active: false }], null]) {
    await withServer(async () => {
      if (feed === null) throw new Error("offline");
      return feed;
    }, async origin => {
      const response = await fetch(origin + "/events");
      assert.equal(response.status, feed === null ? 503 : 200);
      const schema = structuredData(await response.text());
      assert.equal(schema["@type"], "SportsActivityLocation");
    });
  }
});

test("other public pages retain venue-only structured data", async () => {
  await withServer(async () => schedule, async origin => {
    for (const route of ["/", "/book", "/contact", "/about"]) {
      const response = await fetch(origin + route);
      assert.equal(structuredData(await response.text())["@type"], "SportsActivityLocation");
    }
  });
});
