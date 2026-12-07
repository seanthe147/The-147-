import test from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import {
  KIOSK_MENU_QUERY_KEY,
  KIOSK_MENU_STALE_TIME,
  preloadKioskMenu,
  initialMenuPhotoUrls,
  preloadKioskPhotos,
  KIOSK_PHOTO_PRELOAD_LIMIT,
  KIOSK_PHOTO_PRELOAD_CONCURRENCY,
  groupByParentId,
} from "./menu-query.ts";

const menu = [{ id: "food", name: "Food", items: [] }];

function createClient(t, queryFn) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { queryFn, gcTime: Infinity, retry: 2, retryDelay: 1 },
    },
  });
  t.after(() => client.clear());
  return client;
}

test("startup preload shares the menu's existing guarded query and in-flight request", async (t) => {
  let finish;
  const response = new Promise((resolve) => { finish = resolve; });
  const keys = [];
  const client = createClient(t, ({ queryKey }) => {
    keys.push(queryKey);
    return response;
  });

  const preload = preloadKioskMenu(client);
  const screen = client.fetchQuery({
    queryKey: ["/api/menu"],
    staleTime: KIOSK_MENU_STALE_TIME,
  });
  finish(menu);

  assert.deepEqual(await screen, menu);
  await preload;
  assert.deepEqual(keys, [["/api/menu"]]);
  assert.deepEqual(client.getQueryData(KIOSK_MENU_QUERY_KEY), menu);
});

test("preload reuses fresh data without extending the five-second freshness window", async (t) => {
  let calls = 0;
  const client = createClient(t, async () => { calls++; return menu; });
  assert.equal(KIOSK_MENU_STALE_TIME, 5_000);
  client.setQueryData(KIOSK_MENU_QUERY_KEY, menu);
  const updatedAt = client.getQueryState(KIOSK_MENU_QUERY_KEY).dataUpdatedAt;

  await preloadKioskMenu(client);
  assert.equal(calls, 0);
  assert.equal(client.getQueryState(KIOSK_MENU_QUERY_KEY).dataUpdatedAt, updatedAt);
});

test("failed preload neither retries in the background nor caches a fake menu; screen can retry", async (t) => {
  let calls = 0;
  const client = createClient(t, async () => {
    if (++calls === 1) throw new Error("Trial identity check failed");
    return menu;
  });

  await preloadKioskMenu(client);
  assert.equal(calls, 1);
  assert.equal(client.getQueryData(KIOSK_MENU_QUERY_KEY), undefined);
  assert.equal(client.getQueryState(KIOSK_MENU_QUERY_KEY).status, "error");
  assert.deepEqual(
    await client.fetchQuery({ queryKey: KIOSK_MENU_QUERY_KEY }),
    menu,
  );
  assert.equal(calls, 2);
});

function imageItem(id, extra = {}) {
  return { id, variationId: `${id}-v1`, price: 100, imageUrl: `https://images.example.com/${id}.png`, ...extra };
}

test("photo warming matches the cheapest displayed variant without changing price order or age warnings", () => {
  const items = [
    imageItem("beer", { price: 600, is18Plus: true }),
    imageItem("beer", { variationId: "beer-half", price: 300, imageUrl: "https://images.example.com/half.png" }),
    imageItem("cola", { price: 200 }),
  ];
  const grouped = groupByParentId(items);
  assert.deepEqual(grouped.map(item => item.id), ["beer", "cola"]);
  assert.equal(grouped[0].price, 300);
  assert.equal(grouped[0].is18Plus, true);
  assert.deepEqual(grouped[0].variants.map(item => item.price), [300, 600]);
  assert.deepEqual(initialMenuPhotoUrls([{ id: "first", items }]), [items[1].imageUrl, items[2].imageUrl]);
  assert.equal(items[0].price, 600);
});

test("photo selection warms only the first eight visible grouped products", () => {
  const items = [
    imageItem("hidden", { kioskHidden: true }),
    imageItem("beer"),
    imageItem("beer", { variationId: "beer-v2", imageUrl: "https://images.example.com/not-the-card.png" }),
    ...Array.from({ length: 15 }, (_, i) => imageItem(`product-${i}`)),
  ];
  const categories = [
    { id: "hidden", kioskHidden: true, items: [imageItem("excluded")] },
    { id: "empty", items: [] },
    { id: "first", items },
    { id: "later", items: [imageItem("not-needed")] },
  ];
  const urls = initialMenuPhotoUrls(categories);
  assert.equal(urls.length, KIOSK_PHOTO_PRELOAD_LIMIT);
  assert.deepEqual(urls, [items[1].imageUrl, ...items.slice(3, 10).map(i => i.imageUrl)]);
});

test("photo selection follows visible subcategories and deduplicates secure URLs", () => {
  const photo = imageItem("same");
  assert.deepEqual(initialMenuPhotoUrls([{
    id: "parent", items: [], subcategories: [
      { id: "hidden", kioskHidden: true, items: [imageItem("hidden")] },
      { id: "visible", items: [
        photo, imageItem("same-photo", { imageUrl: photo.imageUrl }),
        imageItem("bad", { imageUrl: "not a URL" }),
        imageItem("http", { imageUrl: "http://images.example.com/photo.png" }),
        imageItem("credentials", { imageUrl: "https://user:password@images.example.com/photo.png" }),
      ] },
    ],
  }]), [photo.imageUrl]);
  assert.deepEqual(initialMenuPhotoUrls(undefined), []);
});

test("photo warming uses two workers, never the entire catalogue", async (t) => {
  const categories = [{ id: "first", items: Array.from({ length: 20 }, (_, i) => imageItem(`${i}`)) }];
  const client = createClient(t, async () => categories);
  let active = 0;
  let peak = 0;
  const urls = [];
  await preloadKioskPhotos(client, async url => {
    active++;
    peak = Math.max(peak, active);
    urls.push(url);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return true;
  }, () => true);
  assert.equal(peak, KIOSK_PHOTO_PRELOAD_CONCURRENCY);
  assert.equal(urls.length, KIOSK_PHOTO_PRELOAD_LIMIT);
  assert.deepEqual(client.getQueryData(KIOSK_MENU_QUERY_KEY), categories);
});

test("photo failures cannot reject menu warming or stop remaining first-screen photos", async (t) => {
  const client = createClient(t, async () => [{ id: "first", items: [imageItem("a"), imageItem("b"), imageItem("c")] }]);
  const urls = [];
  await preloadKioskPhotos(client, async url => {
    urls.push(url);
    if (url.endsWith("/a.png")) throw new Error("Image download failed");
    return false;
  }, () => true);
  assert.equal(urls.length, 3);
  assert.equal(client.getQueryState(KIOSK_MENU_QUERY_KEY).status, "success");
});

test("unmount stops queued photo work and failed menu identity starts none", async (t) => {
  const client = createClient(t, async () => [{ id: "first", items: Array.from({ length: 20 }, (_, i) => imageItem(`${i}`)) }]);
  let mounted = true;
  let calls = 0;
  await preloadKioskPhotos(client, async () => {
    calls++;
    mounted = false;
    return true;
  }, () => mounted);
  assert.equal(calls, 1);

  const failed = createClient(t, async () => { throw new Error("Wrong trial identity"); });
  await preloadKioskPhotos(failed, async () => {
    assert.fail("A failed menu must not start photo downloads");
  }, () => true);
  const unmounted = createClient(t, async () => []);
  await preloadKioskPhotos(unmounted, async () => {
    assert.fail("An unmounted root must not start photo downloads");
  }, () => false);
});
