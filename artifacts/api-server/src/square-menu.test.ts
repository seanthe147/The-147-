import assert from "node:assert/strict";
import test from "node:test";

import {
  getMenuFromSquare,
  invalidateMenuCache,
  MENU_CACHE_TTL_MS,
  getMemberDiscountExcludedItemIds,
  isActiveMenuCatalogObject,
  isMemberDiscountExcludedItem,
  isMemberDiscountEligibleItem,
  isVariationSoldOutAtLocation,
  itemUsesAnyMenuCategory,
  selectMenuCategoryId,
} from "./square.ts";

test("uses Square's sold-out flag for the configured location", () => {
  const variation = {
    item_variation_data: {
      location_overrides: [
        { location_id: "OTHER", sold_out: true },
        { location_id: "THE-147", sold_out: true },
      ],
    },
  };

  assert.equal(isVariationSoldOutAtLocation(variation, "THE-147"), true);
  assert.equal(isVariationSoldOutAtLocation(variation, "ANOTHER"), false);
});

test("keeps a variation available when Square has not marked it sold out", () => {
  assert.equal(
    isVariationSoldOutAtLocation(
      {
        item_variation_data: {
          location_overrides: [{ location_id: "THE-147", sold_out: false }],
        },
      },
      "THE-147",
    ),
    false,
  );
});

test("scheduled Square restocks stop being sold out at the reset time", () => {
  const resetAt = "2026-12-02T12:00:00Z";
  const variation = (until?: string) => ({
    item_variation_data: {
      location_overrides: [{ location_id: "THE-147", sold_out: true, sold_out_valid_until: until }],
    },
  });
  const resetMs = Date.parse(resetAt);
  assert.equal(isVariationSoldOutAtLocation(variation(resetAt), "THE-147", resetMs - 1), true);
  assert.equal(isVariationSoldOutAtLocation(variation(resetAt), "THE-147", resetMs), false);
  assert.equal(isVariationSoldOutAtLocation(variation(resetAt), "THE-147", resetMs + 1), false);
  assert.equal(isVariationSoldOutAtLocation(variation(), "THE-147", resetMs), true);
  assert.equal(isVariationSoldOutAtLocation(variation("invalid"), "THE-147", resetMs), true);
});

test("successive Order polls see in-stock, sold-out and restocked Square states", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalLocation = process.env.SQUARE_LOC_ID;
  process.env.SQUARE_LOC_ID = "fixture-location";
  let now = Date.now(), soldOut = false, lists = 0;
  t.mock.method(Date, "now", () => now);
  globalThis.fetch = async (input) => {
    if (String(input).includes("/catalog/list")) {
      lists++;
      return Response.json({ objects: [{
        id: "fixture-item", type: "ITEM",
        item_data: {
          name: "Fixture item", categories: [{ id: "fixture-category" }],
          variations: [{
            id: "fixture-variation", type: "ITEM_VARIATION",
            item_variation_data: {
              name: "Regular", price_money: { amount: 500, currency: "GBP" },
              location_overrides: [{ location_id: "fixture-location", sold_out: soldOut }],
            },
          }],
        },
      }] });
    }
    return Response.json({ objects: [{
      id: "fixture-category", type: "CATEGORY", category_data: { name: "Fixture category" },
    }] });
  };
  try {
    invalidateMenuCache();
    const read = async () => !!(await getMenuFromSquare())[0].items[0].soldOut;
    assert.equal(await read(), false);
    soldOut = true;
    await Promise.all([read(), read()]);
    assert.equal(lists, 1, "coalesced cache must still limit provider load");
    now += 15_000;
    assert.ok(MENU_CACHE_TTL_MS < 15_000);
    assert.equal(await read(), true, "the next Order poll must not reuse the old stock state");
    soldOut = false;
    now += 15_000;
    assert.equal(await read(), false, "restocked items must return to in stock");
    soldOut = true;
    invalidateMenuCache();
    assert.equal(await read(), true, "webhook invalidation must bypass the remaining TTL");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalLocation === undefined) delete process.env.SQUARE_LOC_ID;
    else process.env.SQUARE_LOC_ID = originalLocation;
    invalidateMenuCache();
  }
});

test("prefers an app-configured category over an earlier Square category", () => {
  const item = {
    item_data: {
      categories: [
        { id: "U4FPHVKPDJ3APM2V4NCNDRTK" },
        { id: "square-specials" },
        { id: "app-pub-classics" },
      ],
    },
  };

  assert.equal(
    selectMenuCategoryId(item, new Set(["app-pub-classics"])),
    "app-pub-classics",
  );
});

test("keeps the first eligible Square category when none is app-configured", () => {
  const item = {
    item_data: {
      categories: [
        { id: "U4FPHVKPDJ3APM2V4NCNDRTK" },
        { id: "fallback-category" },
      ],
    },
  };

  assert.equal(selectMenuCategoryId(item, new Set()), "fallback-category");
});

test("rejects deleted or archived menu catalog objects", () => {
  assert.equal(isActiveMenuCatalogObject({ is_deleted: true }), false);
  assert.equal(isActiveMenuCatalogObject({ item_data: { is_archived: true } }), false);
  assert.equal(
    isActiveMenuCatalogObject({ item_variation_data: { is_archived: true } }),
    false,
  );
  assert.equal(isActiveMenuCatalogObject({ category_data: { is_archived: true } }), false);
  assert.equal(isActiveMenuCatalogObject({ item_data: { is_archived: false } }), true);
});

test("honors a hidden category across every Square category assigned to an item", () => {
  const item = {
    categoryIds: ["beer", "hidden-draught"],
  };

  assert.equal(itemUsesAnyMenuCategory(item, new Set(["hidden-draught"])), true);
  assert.equal(itemUsesAnyMenuCategory(item, new Set(["wine"])), false);
});

test("excludes every variation of Fosters, The 147 Lager, and Carlsberg from member discounts", () => {
  const excludedIds = getMemberDiscountExcludedItemIds();

  assert.deepEqual(
    new Set(excludedIds),
    new Set([
      "JZ7SZSGOYKY5RV3VG3WBBZJM",
      "HNDZFILFTLJVB23X5WLWZGX5",
      "XJEZEEDYSLEA4L6TUHTYCKHD",
      "2KBZVKM7Y2M6YDX3C7VGEZ6H",
    ]),
  );
  assert.equal(isMemberDiscountExcludedItem("JZ7SZSGOYKY5RV3VG3WBBZJM"), true);
  assert.equal(isMemberDiscountExcludedItem("HNDZFILFTLJVB23X5WLWZGX5"), true);
  assert.equal(isMemberDiscountExcludedItem("XJEZEEDYSLEA4L6TUHTYCKHD"), true);
  assert.equal(isMemberDiscountExcludedItem("2KBZVKM7Y2M6YDX3C7VGEZ6H"), true);
  assert.equal(isMemberDiscountExcludedItem("4PG6COZWTPBHCDV2XLPLAVSJ"), false);
  assert.equal(isMemberDiscountExcludedItem("D4FG2XLD4VQY4S6XDKCGFHCP"), false);
});

test("keeps blocked lager at full price without blocking eligible basket lines", () => {
  assert.equal(
    isMemberDiscountEligibleItem("XJEZEEDYSLEA4L6TUHTYCKHD", false, false),
    false,
  );
  assert.equal(
    isMemberDiscountEligibleItem("XJEZEEDYSLEA4L6TUHTYCKHD", true, false),
    false,
  );
  assert.equal(
    isMemberDiscountEligibleItem("JZ7SZSGOYKY5RV3VG3WBBZJM", false, false),
    false,
  );
  assert.equal(
    isMemberDiscountEligibleItem("HNDZFILFTLJVB23X5WLWZGX5", false, false),
    false,
  );
  assert.equal(
    isMemberDiscountEligibleItem("eligible-food-item", false, false),
    true,
  );
  assert.equal(
    isMemberDiscountEligibleItem("eligible-food-item", true, true),
    false,
  );
  assert.equal(
    isMemberDiscountEligibleItem("eligible-food-item", true, false),
    true,
  );
});