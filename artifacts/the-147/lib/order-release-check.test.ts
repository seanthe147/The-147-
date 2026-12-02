import assert from "node:assert/strict";
import test from "node:test";

import { pintHalfMenuFixture } from "../fixtures/pint-half-menu.ts";
import { flattenMenuItems, groupMenuItems } from "./menu-grouping.ts";
import {
  buildOrderCartPayload,
  collectSelectedModifiers,
} from "./order-customization.ts";

test("a Pint and Half API response stays one customisable Order card", () => {
  const [category] = pintHalfMenuFixture;
  const productCards = groupMenuItems(category.items);

  assert.equal(productCards.length, 1, "the Order screen must render one product card");
  assert.equal(productCards[0].id, "square-item-lager");
  assert.deepEqual(
    productCards[0].variations.map((variation) => variation.variationName),
    ["Half", "Pint"],
    "the card must offer both Square variations",
  );

  const pint = productCards[0].variations.find(
    (variation) => variation.variationName === "Pint",
  );
  assert.ok(pint, "the Pint choice must be available");

  const modifiers = collectSelectedModifiers(pint, {
    "square-modifier-list-shandy": ["square-modifier-lemonade"],
  });
  const cartItem = buildOrderCartPayload(pint, modifiers);

  assert.deepEqual(cartItem, {
    variationId: "square-variation-pint",
    itemId: "square-item-lager",
    name: "House Lager — Pint",
    price: 500,
    modifiers: [
      {
        catalogObjectId: "square-modifier-lemonade",
        name: "Add lemonade",
        price: 25,
      },
    ],
  });
});

test("fresh stock in nested categories updates product cards and size choices in both directions", () => {
  const [category] = pintHalfMenuFixture;
  const menuAt = (soldOut: boolean) => [{
    ...category,
    items: [],
    subcategories: [{
      ...category,
      id: "nested-draught",
      items: category.items.map(item => ({ ...item, soldOut })),
    }],
  }];
  for (const soldOut of [false, true, false]) {
    const currentItems = flattenMenuItems(menuAt(soldOut));
    const [group] = groupMenuItems(currentItems);
    assert.equal(group.soldOut, soldOut);
    assert.ok(group.variations.every(item => item.soldOut === soldOut));
    assert.equal(
      currentItems.find(item => item.variationId === "square-variation-pint")?.soldOut,
      soldOut,
      "an open modifier selector must resolve the current variation, not its tap-time snapshot",
    );
  }
});

test("one sold-out size does not disable the other size or the whole product", () => {
  const [category] = pintHalfMenuFixture;
  const [group] = groupMenuItems(category.items.map((item, i) => ({ ...item, soldOut: i === 0 })));
  assert.equal(group.soldOut, false);
  assert.equal(group.variations[0].soldOut, true);
  assert.equal(group.variations[1].soldOut, false);
});