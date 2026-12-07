import test from "node:test";
import assert from "node:assert/strict";
import { QueryClient } from "@tanstack/react-query";
import {
  KIOSK_MENU_QUERY_KEY,
  KIOSK_MENU_STALE_TIME,
  preloadKioskMenu,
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
