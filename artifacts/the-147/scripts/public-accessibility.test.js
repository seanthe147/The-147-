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
  return (element.openingElement || element).attributes.properties.find(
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

for (const [screen, fields] of Object.entries({
  booking: {
    "booking-name-input": "Full Name (required)",
    "booking-email-input": "Email (required)",
    "booking-phone-input": "Phone (required)",
    "booking-notes-input": "Notes (optional)",
  },
  contact: {
    "contact-name": "Name (required)",
    "contact-email": "Email (required)",
    "contact-phone": "Phone (optional)",
    "contact-message": "Message (required)",
  },
})) {
  test(`${screen}: public form inputs have persistent accessible labels`, () => {
    const source = parseScreen(screen);
    const found = new Set();
    walk(source, (node) => {
      if (!ts.isJsxSelfClosingElement(node) || node.tagName.getText(source) !== "TextInput") return;
      const id = attribute(node, "testID");
      if (!id || !ts.isStringLiteral(id) || !Object.hasOwn(fields, id.text)) return;
      const label = attribute(node, "accessibilityLabel");
      assert.ok(label && ts.isStringLiteral(label), `${id.text}: missing accessible label`);
      assert.equal(label.text, fields[id.text]);
      found.add(id.text);
    });
    assert.deepEqual([...found].sort(), Object.keys(fields).sort());
  });
}

test("home account control has an accessible name and button role", () => {
  const source = parseScreen("(tabs)/index");
  let count = 0;
  walk(source, (node) => {
    if (!ts.isJsxElement(node) || node.openingElement.tagName.getText(source) !== "Pressable") return;
    if (!attribute(node, "onPress")?.getText(source).includes('router.push("/account")')) return;
    count++;
    assert.equal(attribute(node, "accessibilityLabel")?.text, "Account");
    assert.equal(attribute(node, "accessibilityRole")?.text, "button");
  });
  assert.equal(count, 1);
});

test("booking widget card titles use headings without changing title spacing", () => {
  const html = readFileSync(
    path.join(appRoot, "../api-server/src/templates/booking-widget.html"), "utf8",
  );
  const titles = [...html.matchAll(/<(\w+)\b[^>]*class="card-title"[^>]*>([^<]+)<\/\1>/g)];
  assert.deepEqual(titles.map(([, tag, title]) => [tag, title]), [
    ["h2", "Choose a Table"],
    ["h2", "Which Snooker Table?"],
    ["h2", "Which Pool Table?"],
    ["h2", "Party Size"],
    ["h2", "Select a Date"],
    ["h3", "Duration"],
    ["h3", "Available Times"],
    ["h2", "Your Details"],
    ["h2", "Confirm Your Booking"],
  ]);
  assert.match(html, /\.card-title\s*\{[^}]*margin:\s*0 0 4px;/);
});
