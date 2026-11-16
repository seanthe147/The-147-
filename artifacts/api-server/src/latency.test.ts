import { test } from "node:test";
import "./latency-auth.test";
import "./latency-loyalty.test";
import "./latency-loyalty-route.test";
import "./latency-providers.test";
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { hashPassword, verifyPassword } from "./encryption";
import { fetchTicketSourceEvents, clearEventCache } from "./ticketsource";
import { getMenuFromSquare, invalidateMenuCache, getLoyaltyProgram, invalidateLoyaltyProgram } from "./square";

test("async credentials preserve legacy hashes and yield while concurrent checks run", async () => {
  const salt = "fixture-salt";
  const legacy = scryptSync("old-password", salt, 64).toString("hex");
  assert.equal((await hashPassword("old-password", salt)).hash, legacy);
  assert.equal(await verifyPassword("wrong", legacy, salt), false);
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  try {
    assert.ok((await Promise.all(Array.from({ length: 8 }, () => verifyPassword("old-password", legacy, salt)))).every(Boolean));
    assert.ok(ticks > 0, "credential work must yield to unrelated requests");
  } finally { clearInterval(timer); }
});

test("TicketSource shares refreshes, bounds date lookups and caches empty success", async () => {
  const original = globalThis.fetch;
  const key = process.env.TICKETSOURCE_API_KEY;
  process.env.TICKETSOURCE_API_KEY = "fixture-only";
  let active = 0, peak = 0, calls = 0, empty = false;
  globalThis.fetch = async input => {
    calls++;
    const url = String(input);
    if (!url.includes("/dates?")) return Response.json({ data: empty ? [] : Array.from({length: 6}, (_, i) => ({
      id: String(i), attributes: { name: String(i), activated: true, archived: false },
    })) });
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 10)); active--;
    return Response.json({ data: [] });
  };
  try {
    clearEventCache();
    const results = await Promise.all(Array.from({length: 10}, () => fetchTicketSourceEvents()));
    assert.ok(results.every(r => r.length === 6));
    assert.equal(calls, 7);
    assert.equal(peak, 3);
    clearEventCache(); empty = true; calls = 0;
    assert.deepEqual(await fetchTicketSourceEvents(), []);
    assert.deepEqual(await fetchTicketSourceEvents(), []);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    if (key === undefined) delete process.env.TICKETSOURCE_API_KEY; else process.env.TICKETSOURCE_API_KEY = key;
    clearEventCache();
  }
});

test("Square menu coalesces misses, overlaps independent requests and program cache invalidates", async () => {
  const original = globalThis.fetch;
  const location = process.env.SQUARE_LOC_ID;
  process.env.SQUARE_LOC_ID = "fixture-location";
  let lists = 0, programs = 0, active = 0, peak = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("/loyalty/programs")) { programs++; return Response.json({ programs: [{ id: "program" }] }); }
    if (url.includes("/catalog/list")) {
      lists++;
      return Response.json({objects: [{id:"item",type:"ITEM",item_data:{
        name:"Fixture beer",categories:[{id:"cat"}],image_ids:["img"],
        modifier_list_info:[{modifier_list_id:"mod"}],
        variations:[{id:"variation",type:"ITEM_VARIATION",item_variation_data:{name:"Pint",price_money:{amount:500,currency:"GBP"}}}],
      }}]});
    }
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 10));
    active--;
    const ids = JSON.parse(String(init?.body)).object_ids;
    return Response.json({objects: ids.map((id: string) => id === "cat" ?
      {id,type:"CATEGORY",category_data:{name:"Beer"}} : id === "mod" ?
      {id,type:"MODIFIER_LIST",modifier_list_data:{name:"Options",modifiers:[]}} :
      {id,type:"IMAGE",image_data:{url:"https://example.invalid/image.png"}})});
  };
  try {
    invalidateMenuCache(); invalidateLoyaltyProgram();
    const menus = await Promise.all(Array.from({length: 10}, () => getMenuFromSquare()));
    assert.equal(lists, 1);
    assert.ok(peak >= 2 && peak <= 3);
    assert.ok(menus.every(m => m[0]?.name === "Beer"));
    await Promise.all([getLoyaltyProgram(),getLoyaltyProgram()]);
    assert.equal(programs, 1);
    invalidateLoyaltyProgram();
    await getLoyaltyProgram(); assert.equal(programs, 2);
    invalidateMenuCache(); await getMenuFromSquare(); assert.equal(lists, 2);
  } finally {
    globalThis.fetch = original;
    if (location === undefined) delete process.env.SQUARE_LOC_ID; else process.env.SQUARE_LOC_ID = location;
    invalidateMenuCache(); invalidateLoyaltyProgram();
  }
});

test("menu invalidation rejects stale cache fills and a failed refresh can retry", async () => {
  const original = globalThis.fetch;
  const location = process.env.SQUARE_LOC_ID;
  process.env.SQUARE_LOC_ID = "fixture";
  let release!: () => void, calls = 0, fail = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  globalThis.fetch = async input => {
    assert.match(String(input), /catalog\/list/);
    calls++;
    if (fail) throw new Error("temporary network failure");
    await gate;
    return Response.json({objects:[]});
  };
  try {
    invalidateMenuCache();
    const stale = getMenuFromSquare();
    invalidateMenuCache();
    release(); await stale;
    await getMenuFromSquare();
    assert.equal(calls,2,"invalidation must prevent an older response filling the cache");
    invalidateMenuCache(); fail=true;
    await assert.rejects(getMenuFromSquare(), /temporary/);
    fail=false; await getMenuFromSquare();
    assert.equal(calls,4,"failed refresh must release the in-flight entry");
  } finally {
    globalThis.fetch=original;
    if(location===undefined)delete process.env.SQUARE_LOC_ID;else process.env.SQUARE_LOC_ID=location;
    invalidateMenuCache();
  }
});

test("TicketSource date failures are retried rather than cached as empty success", async () => {
  const original = globalThis.fetch;
  const key = process.env.TICKETSOURCE_API_KEY;
  process.env.TICKETSOURCE_API_KEY="fixture-only";
  let failed = true, lists = 0;
  globalThis.fetch = async input => {
    if (!String(input).includes("/dates?")) {
      lists++;
      return Response.json({data:[{id:"event",attributes:{name:"Fixture event",activated:true,archived:false}}]});
    }
    if(failed) return new Response("temporary failure",{status:503});
    return Response.json({data:[]});
  };
  try {
    clearEventCache();
    assert.deepEqual(await fetchTicketSourceEvents(),[]);
    failed=false;
    assert.equal((await fetchTicketSourceEvents()).length,1);
    assert.equal(lists,2,"a failed dates lookup must not fill the empty cache");
    await fetchTicketSourceEvents();
    assert.equal(lists,2);
  } finally {
    globalThis.fetch=original;
    if(key===undefined)delete process.env.TICKETSOURCE_API_KEY;else process.env.TICKETSOURCE_API_KEY=key;
    clearEventCache();
  }
});
