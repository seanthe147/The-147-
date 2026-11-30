import { test } from "node:test";
import assert from "node:assert/strict";
import { needs18PlusBadge, withAlcoholBadges } from "./alcohol-badges.ts";

const item = (name, extra = {}) => ({ id: name, variationId: name, name, description: "", price: 500, ...extra });

test("alcohol categories, mixed bottles and alcohol-containing hot drinks get warnings", () => {
  for (const [name, category] of [
    ["Asahi", "Beer"], ["Chardonnay", "Wine & Fizz"], ["Archers", "Spirits"],
    ["Koppaberg Raspberry", "Bottles"], ["Bacardi Breezer Lime", "Bottles"],
    ["Rekorderlig Wild Berries Cider", "Bottles"], ["Thatcher's Gold", "Bottles"],
    ["VK Blue", "Bottles"], ["WKD BLUE", "Bottles"], ["Hooch", "Bottles"], ["Reef", "Bottles"],
    ["Bailey's Hot Chocolate", "Hot Drinks"], ["Orange Bailey's Hot Chocolate", "Hot Drinks"],
    ["Strawberry Woo Woo (Funkin)", "Offers & Promotions"], ["Espresso Martini (Funkin)", "Offers & Promotions"],
    ["Bud Light *", "Food"], ["Magnum", "Bottles"],
  ]) assert.equal(needs18PlusBadge(item(name), category), true, name);
});
test("zero-alcohol drinks, soft drinks and mixers do not get inferred warnings", () => {
  for (const [name, category] of [
    ["Asahi 0%", "Beer"], ["Guinness 0% (Low & No Alcohol)", "Low & No alcohol"],
    ["Heineken Zero", "Beer"], ["Captain Morgan Spiced 0%", "Spirits"],
    ["Gordon's Alc Free", "Spirits"], ["Gordon's Alcohol-Free", "Spirits"],
    ["Kopparberg Non Alcoholic Wild Berrys", "Bottles"],
    ["Rekorderlig Strawberry-Lime Alcohol Free Cider", "Bottles"], ["Becks Blue", "Bottles"],
    ["Schweppes Tonic Water", "Bottles"], ["J20 Dragonberry", "Bottles"],
    ["Schweppes Ginger Beer", "Soft Drinks"], ["Hot Chocolate", "Hot Drinks"],
    ["Bottled Water", "Soft Drinks"], ["Chicken & Cheese Melt Panini", "Panini"],
  ]) assert.equal(needs18PlusBadge(item(name), category), false, name);
});
test("staff flags, positive ABV and alcohol ingredients are preserved", () => {
  assert(needs18PlusBadge(item("Special", { is18Plus: true }), "Specials"));
  assert(needs18PlusBadge(item("Low alcohol beer", { description: "0.5% ABV" }), "Low & No alcohol"));
  assert(needs18PlusBadge(item("Baby Guinness", { description: "Single. 0% ABV, Spirit - Liqueur - Coffee" }), "Spirits"));
  assert(needs18PlusBadge(item("VK Apple", { description: "0% ABV, Cider - Sweet" }), "Bottles"));
  assert.equal(needs18PlusBadge(item("Becks Blue", { description: "0.3% ABV" }), "Bottles"), false);
  assert(needs18PlusBadge(item("Seasonal special", { description: "Made with rum and cream" }), "Specials"));
  assert(needs18PlusBadge(item("Choices", { variants: [item("Alcohol-free"), item("Spirit", { is18Plus: true })] }), ""));
});
test("nested menu warnings are derived without mutating the source", () => {
  const categories = [{ id: "drinks", name: "Drinks", items: [], subcategories: [
    { id: "wine", name: "Wine & Fizz", items: [item("Chardonnay")] },
  ] }];
  assert(withAlcoholBadges(categories)[0].subcategories[0].items[0].is18Plus);
  assert.equal(categories[0].subcategories[0].items[0].is18Plus, undefined);
});
