const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const appRoot = path.resolve(__dirname, "..");
const screens = [
  "booking",
  "contact",
  "privacy-policy",
  "cookie-policy",
  "gdpr-rights",
  "cancellation-policy",
  "membership",
  "(tabs)/order",
];

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function attribute(element, name) {
  return element.openingElement.attributes.properties.find(
    (attr) => ts.isJsxAttribute(attr) && attr.name.text === name,
  )?.initializer;
}

function parseScreen(screen) {
  return ts.createSourceFile(
    `${screen}.tsx`,
    readFileSync(path.join(appRoot, "app", `${screen}.tsx`), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

// Source contracts, not a substitute for VoiceOver/TalkBack testing. Check the
// actual JSX controls so comments and unrelated strings cannot satisfy a test.
for (const screen of screens) {
  test(`${screen}: every icon-only Pressable has a name and button role`, () => {
    const source = parseScreen(screen);
    let count = 0;
    walk(source, (node) => {
      if (!ts.isJsxElement(node) || node.openingElement.tagName.getText(source) !== "Pressable") return;
      const tags = [];
      walk(node, (child) => {
        if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) {
          tags.push(child.tagName.getText(source));
        }
      });
      if (!tags.includes("Ionicons") || tags.includes("Text")) return;
      count++;
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      const label = attribute(node, "accessibilityLabel");
      assert.ok(label, `Missing name at ${screen}:${line}`);
      if (ts.isStringLiteral(label)) {
        assert.ok(label.text.trim().length > 0, `Empty name at ${screen}:${line}`);
      } else {
        assert.ok(ts.isJsxExpression(label) && label.expression, `Empty name at ${screen}:${line}`);
      }
      const role = attribute(node, "accessibilityRole");
      assert.ok(role && ts.isStringLiteral(role) && role.text === "button", `Missing button role at ${screen}:${line}`);
    });
    assert.ok(count > 0, `Expected icon-only controls in ${screen}`);
  });
}

test("order quantity buttons identify both the action and the item", () => {
  const source = parseScreen("(tabs)/order");
  let count = 0;
  walk(source, (node) => {
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText(source) !== "Pressable") return;
    const handler = attribute(node, "onPress")?.getText(source) || "";
    if (!handler.includes("updateQuantity(")) return;
    count++;
    const label = attribute(node, "accessibilityLabel")?.getText(source) || "";
    assert.ok(label.includes(handler.includes("-1") ? "Decrease quantity for" : "Increase quantity for"));
    assert.ok(label.includes("${item.name}"), "Quantity control must name the affected item");
  });
  assert.equal(count, 3, "Menu decrement and both cart quantity controls are covered");
});

test("account deletion checkbox references its full confirmation text", () => {
  const html = readFileSync(
    path.join(appRoot, "../api-server/src/templates/delete-account.html"), "utf8",
  );
  const checkbox = html.match(/<input\b[^>]*\bid="confirm-check"[^>]*>/)?.[0];
  assert.ok(checkbox);
  assert.match(checkbox, /type="checkbox"/);
  assert.match(checkbox, /\brequired\b/);
  const labelId = checkbox.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.equal(labelId, "confirm-label");
  const label = html.match(/<span id="confirm-label">([^<]+)<\/span>/)?.[1];
  assert.ok(label);
  assert.match(label, /permanently delete my account and all associated data/);
  assert.match(label, /cannot be undone/i);
});

test("public landing document declares British English", () => {
  const html = readFileSync(path.join(appRoot, "server/templates/landing-page.html"), "utf8");
  assert.match(html, /<html\b[^>]*\blang="en-GB"[^>]*>/);
});
