import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("./templates/staff-dashboard.html", import.meta.url), "utf8");
const start = html.indexOf("  function renderHistory(a)");
const end = html.indexOf("\n})();", start);
assert.ok(start >= 0 && end > start);
const escapeSource = html.match(/  function esc\(s\)\{[^\n]+/);
assert.ok(escapeSource);
const context = vm.createContext({
  ca: { tab: "orders" },
  dt: () => "16/11/2026",
  money: (pence: number) => `£${(pence / 100).toFixed(2)}`,
  statusPill: () => "Paid",
  // Minimal DOM text-node serialization for the production esc helper.
  document: { createElement: () => ({
    textContent: "",
    get innerHTML() {
      return String(this.textContent).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    },
  }) },
});
vm.runInContext(escapeSource[0] + "\n" + html.slice(start, end), context);
const format = (items: unknown): string => context.orderItems(items);
const render = (items: unknown): string => context.renderHistory({
  orders: [{ itemsJson: items, totalPence: 650, paymentMethod: "Card", status: "paid" }],
});

test("persisted mixers remain associated with their respective products", () => {
  const items = [
    { quantity: 2, name: "Gin", modifiers: ["Tonic", "Lime"] },
    { quantity: 1, name: "Vodka", modifiers: ["Cola"] },
    { quantity: 1, name: "Crisps" },
  ];
  const summary = "2 x Gin (Tonic, Lime), 1 x Vodka (Cola), 1 x Crisps";
  assert.equal(format(JSON.stringify(items)), summary);
  assert.ok(render(JSON.stringify(items)).includes(`<td>${summary}</td>`));
});

test("provisional and mixed modifiers include free additions without changing totals or input", () => {
  const items = [{ quantity: 1, name: "Gin", modifiers: [
    { name: "Tonic", pricePence: 100 }, { name: "Ice", pricePence: 0 }, "Lime",
  ] }];
  const before = JSON.stringify(items);
  assert.equal(format(items), "1 x Gin (Tonic, Ice, Lime)");
  assert.match(render(items), /<td>1 x Gin \(Tonic, Ice, Lime\)<\/td><td>£6\.50<\/td>/);
  assert.equal(JSON.stringify(items), before);
});

test("legacy names and quantities and absent modifiers retain their formatting", () => {
  assert.equal(format([{ qty: 3, title: "Beer" }, { name: "Water", modifiers: [] }, {}]),
    "3 x Beer, 1 x Water, 1 x item");
  assert.equal(format([{ name: "Beer", modifiers: null }]), "1 x Beer");
});

test("malformed history and unusable modifiers do not hide valid items", () => {
  for (const value of ["not json", "null", "{}", null, undefined, [], [null, 7]]) {
    assert.equal(format(value), "—");
  }
  assert.equal(format([null, { name: "Gin", modifiers: [null, {}, 12, "", "  ", { name: 7 }, "Tonic"] }]),
    "1 x Gin (Tonic)");
  assert.equal(format([{ name: "Beer", modifiers: "not an array" }]), "1 x Beer");
});

test("history escapes quantities, products and both modifier formats exactly once", () => {
  const result = render([{ quantity: "<b>2</b>", name: '<img src=x onerror="alert(1)"> & Gin',
    modifiers: ["<script>alert(1)</script>", { name: 'Lime & "ice"' }] }]);
  assert.ok(result.includes('&lt;b&gt;2&lt;/b&gt; x &lt;img src=x onerror="alert(1)"&gt; &amp; Gin'));
  assert.ok(result.includes('&lt;script&gt;alert(1)&lt;/script&gt;, Lime &amp; "ice"'));
  assert.doesNotMatch(result, /<img|<script|<b>|&amp;lt;|&amp;amp;/);
});
