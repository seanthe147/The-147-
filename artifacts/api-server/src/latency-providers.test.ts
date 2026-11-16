import assert from "node:assert/strict";
import test, { mock } from "node:test";
import {
  getMenuFromSquare, invalidateMenuCache, getLoyaltyProgram,
  invalidateLoyaltyProgramCache, createLoyaltyRewardTier, deleteLoyaltyRewardTier,
} from "./square";
import { fetchTicketSourceEvents, clearEventCache } from "./ticketsource";

const pause = (ms = 15) => new Promise(resolve => setTimeout(resolve, ms));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("cold/expired menu refresh coalesces requests and bounds independent batches", async t => {
  invalidateMenuCache();
  t.after(() => { mock.restoreAll(); invalidateMenuCache(); });
  let active = 0, peak = 0, calls = 0;
  let clock = Date.now();
  mock.method(Date, "now", () => clock);
  const items = Array.from({ length: 205 }, (_, i) => ({
    id: `item-${i}`, type: "ITEM", item_data: {
      name: `Product ${i}`, categories: [{ id: "category" }],
      image_ids: [`image-${i}`], modifier_list_info: [{ modifier_list_id: `modifier-${i}` }],
      variations: [{ id: `variation-${i}`, item_variation_data: { price_money: { amount: 100 } } }],
    },
  }));
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls++; active++; peak = Math.max(peak, active);
    await pause();
    active--;
    if (url.includes("/catalog/list")) return json({ objects: items });
    const ids = JSON.parse(String(init.body)).object_ids as string[];
    assert.ok(ids.length <= 100);
    return json({ objects: ids.map(id =>
      id === "category" ? { id, category_data: { name: "Drinks", image_ids: ["category-image"] } } :
      id.startsWith("modifier-") ? { id, type: "MODIFIER_LIST", modifier_list_data: { name: "Extra" } } :
      { id, image_data: { url: `https://images.example.test/${id}` } },
    ) });
  });
  const start = performance.now();
  const menus = await Promise.all(Array.from({ length: 8 }, () => getMenuFromSquare()));
  const coldMs = performance.now() - start;
  assert.equal(calls, 9, "one list + category + three modifier batches + three item-image batches + category image");
  assert.equal(peak, 3);
  assert.ok(menus.every(menu => menu === menus[0]));
  assert.equal(menus[0][0].items.length, 205);
  assert.equal(menus[0][0].items[0].modifiers?.[0].name, "Extra");
  assert.match(menus[0][0].imageUrl!, /category-image/);
  await getMenuFromSquare();
  assert.equal(calls, 9);
  clock += 60_001;
  await Promise.all([getMenuFromSquare(), getMenuFromSquare()]);
  assert.equal(calls, 18, "one coalesced refresh after the unchanged 60-second TTL");
  console.info(`Mock menu refresh: ${coldMs.toFixed(1)}ms, 9 calls, peak concurrency ${peak}, 8 callers`);
});

test("catalog invalidation cannot let an older in-flight refresh repopulate the cache", async t => {
  invalidateMenuCache();
  t.after(() => { mock.restoreAll(); invalidateMenuCache(); });
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  mock.method(globalThis, "fetch", async () => {
    calls++;
    if (calls === 1) await gate;
    return json({ objects: [] });
  });
  const old = getMenuFromSquare();
  await pause(1);
  invalidateMenuCache();
  const current = await getMenuFromSquare();
  release();
  await old;
  assert.equal(await getMenuFromSquare(), current);
  assert.equal(calls, 2);
});

test("failed menu refresh clears its in-flight promise and can retry", async t => {
  invalidateMenuCache();
  t.after(() => { mock.restoreAll(); invalidateMenuCache(); });
  let calls = 0;
  mock.method(globalThis, "fetch", async () => {
    if (++calls === 1) throw new Error("offline");
    return json({ objects: [] });
  });
  await assert.rejects(getMenuFromSquare(), /offline/);
  assert.deepEqual(await getMenuFromSquare(), []);
  assert.equal(calls, 2);
});

test("menu cursor pages remain sequential and optional batch failures stay isolated", async t => {
  invalidateMenuCache();
  t.after(() => { mock.restoreAll(); invalidateMenuCache(); });
  let pages = 0;
  const seen: string[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/catalog/list")) {
      pages++;
      if (pages === 1) {
        assert.ok(!url.includes("cursor="));
        await pause(1);
        return json({ objects: [], cursor: "second page" });
      }
      assert.ok(url.includes("cursor=second%20page"));
      return json({ objects: [{ id: "item", type: "ITEM", item_data: {
        name: "Drink", categories: [{ id: "category" }], image_ids: ["image"],
        modifier_list_info: [{ modifier_list_id: "modifier" }],
        variations: [{ id: "variation", item_variation_data: {
          location_overrides: [{ location_id: "fixture", sold_out: true }],
        } }],
      } }] });
    }
    const id = JSON.parse(String(init.body)).object_ids[0];
    seen.push(id);
    if (id === "category") return json({ objects: [{ id, category_data: { name: "Drinks" } }] });
    throw new Error("optional provider failure");
  });
  const menu = await getMenuFromSquare();
  assert.equal(pages, 2);
  assert.deepEqual(seen.sort(), ["category", "image", "modifier"]);
  assert.equal(menu[0].items[0].soldOut, true);
  assert.equal(menu[0].items[0].modifiers, undefined);
  assert.equal(menu[0].items[0].imageUrl, undefined);
});

test("program reads coalesce, expire, invalidate on staff edits, and retry failures", async t => {
  invalidateLoyaltyProgramCache();
  t.after(() => { mock.restoreAll(); invalidateLoyaltyProgramCache(); });
  let reads = 0, fail = false;
  let clock = Date.now();
  mock.method(Date, "now", () => clock);
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method !== "GET") return json({ reward_tier: { id: "tier", name: "Reward" } });
    reads++;
    await pause(1);
    if (fail) throw new Error("offline");
    return json({ programs: [{ id: "program", status: "ACTIVE" }] });
  });
  await Promise.all(Array.from({ length: 8 }, () => getLoyaltyProgram()));
  assert.equal(reads, 1);
  clock += 60_001;
  await getLoyaltyProgram();
  assert.equal(reads, 2);
  await createLoyaltyRewardTier("program", "Reward", "FIXED_AMOUNT", 100);
  await getLoyaltyProgram();
  assert.equal(reads, 3);
  await deleteLoyaltyRewardTier("program", "tier");
  await getLoyaltyProgram();
  assert.equal(reads, 4);
  invalidateLoyaltyProgramCache();
  fail = true;
  await assert.rejects(getLoyaltyProgram(), /offline/);
  fail = false;
  await getLoyaltyProgram();
  assert.equal(reads, 6);
});

test("TicketSource refresh uses three workers, shares expired work and preserves sorting", async t => {
  clearEventCache();
  t.after(() => { mock.restoreAll(); clearEventCache(); });
  let active = 0, peak = 0, calls = 0, lists = 0;
  let clock = Date.now();
  mock.method(Date, "now", () => clock);
  mock.method(globalThis, "fetch", async (url: string) => {
    calls++;
    if (url.endsWith("/events?per_page=100")) {
      lists++;
      return json({ data: Array.from({ length: 6 }, (_, i) => ({
        id: String(i), attributes: { name: `Event ${i}`, activated: true, archived: false },
      })) });
    }
    active++; peak = Math.max(peak, active);
    await pause();
    active--;
    const id = Number(url.match(/events\/(\d+)\//)![1]);
    return json({ data: [
      { id: String(id), attributes: { start: `2026-12-${String(10 - id).padStart(2, "0")}T19:00:00Z`, public: true, cancelled: false, on_sale: id !== 1 } },
      { id: "private", attributes: { public: false } },
      { id: "cancelled", attributes: { public: true, cancelled: true } },
    ] });
  });
  const start = performance.now();
  const results = await Promise.all(Array.from({ length: 8 }, () => fetchTicketSourceEvents()));
  const coldMs = performance.now() - start;
  assert.equal(calls, 7);
  assert.equal(peak, 3);
  assert.equal(lists, 1);
  assert.ok(results.every(events => events === results[0]));
  assert.equal(results[0].length, 6);
  assert.deepEqual(results[0].map(e => e.id), ["5_5", "4_4", "3_3", "2_2", "1_1", "0_0"]);
  assert.equal(results[0].find(e => e.id === "1_1")?.isSoldOut, true);
  clock += 10 * 60_000 + 1;
  await Promise.all([fetchTicketSourceEvents(), fetchTicketSourceEvents()]);
  assert.equal(lists, 2);
  assert.equal(calls, 14);
  console.info(`Mock events refresh: ${coldMs.toFixed(1)}ms, 7 calls, peak concurrency ${peak}, 8 callers`);
});

test("successful empty TicketSource results are cached; failed refreshes preserve snapshots and retry", async t => {
  clearEventCache();
  t.after(() => { mock.restoreAll(); clearEventCache(); });
  let calls = 0, fail = false;
  let clock = Date.now();
  mock.method(Date, "now", () => clock);
  mock.method(globalThis, "fetch", async () => {
    calls++;
    if (fail) throw new Error("offline");
    return json({ data: [] });
  });
  await fetchTicketSourceEvents();
  await fetchTicketSourceEvents();
  assert.equal(calls, 1);
  clock += 10 * 60_000 + 1;
  fail = true;
  assert.deepEqual(await fetchTicketSourceEvents(), []);
  fail = false;
  await fetchTicketSourceEvents();
  assert.equal(calls, 3);
});
