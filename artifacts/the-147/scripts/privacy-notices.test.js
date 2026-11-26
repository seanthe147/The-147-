const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

// Offline source contracts: parse JSX rather than matching whole source files,
// so comments, imports and styles cannot satisfy a required disclosure.
// These check copy and route handlers, not runtime visibility or navigation.
const files = {
  banner: "components/ConsentBanner.tsx",
  privacy: "app/privacy-policy.tsx",
  cookies: "app/cookie-policy.tsx",
  account: "app/account.tsx",
};
const normalize = (text) => text.replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
function parse(source) {
  return ts.createSourceFile("notice.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}
function visibleText(node) {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isJsxExpression(node)) {
    return node.expression && ts.isStringLiteralLike(node.expression) ? node.expression.text : "";
  }
  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
    return node.children.map(visibleText).join(" ");
  }
  return "";
}
function blocks(tree) {
  const result = [];
  walk(tree, (node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === "Text") {
      result.push(normalize(visibleText(node)));
    }
    if (ts.isJsxAttribute(node) && /^(title|label|description|placeholder)$/.test(node.name.text)) {
      if (node.initializer && ts.isStringLiteral(node.initializer)) result.push(normalize(node.initializer.text));
    }
  });
  return result;
}
function requiresCopy(tree, pattern, message) {
  assert.ok(blocks(tree).some((text) => pattern.test(text)), message);
}
function privacyLinks(tree) {
  const links = [];
  walk(tree, (node) => {
    if (!ts.isJsxElement(node) || !/Privacy Policy/i.test(visibleText(node))) return;
    const handler = node.openingElement.attributes.properties.find(
      (attr) => ts.isJsxAttribute(attr) && attr.name.text === "onPress",
    );
    if (!handler) return;
    walk(handler, (child) => {
      if (ts.isCallExpression(child) && child.expression.getText(tree) === "router.push" &&
          child.arguments.length && ts.isStringLiteral(child.arguments[0]) &&
          child.arguments[0].text === "/privacy-policy") links.push(node);
    });
  });
  return links;
}
const prohibited = [
  /\b(?:we|this app|the app)\s+(?:do not|don't|never|does not|doesn't)\s+(?:ever\s+)?share\b/i,
  /\bno\s+(?:(?:third[- ]party|personal|data)\s+)*sharing\b/i,
  /\b(?:we|this app|the app)\s+(?:do not|don't|never|does not|doesn't)\s+(?:track|collect (?:any )?usage data)\b/i,
  /\b(?:no|without|free of)\s+(?:any\s+)?(?:third[- ]party\s+)?(?:tracking|analytics)\b/i,
  /\b(?:data|information)\s+(?:never leaves|is never (?:shared|sent))\s+(?:your device|with third parties)\b/i,
  /\b(?:birthday|date of birth)\s*(?:is\s+)?\(?\s*(?:optional|not required)\b/i,
  /\b(?:birthday|date of birth).{0,60}\b(?:used|required|needed)\s+(?:only\s+)?(?:for age verification|to (?:verify|confirm|check) your age)\b/i,
  /\b(?:verify|confirm|check) your age.{0,40}\b(?:birthday|date of birth)\b/i,
];
function checkClaims(tree) {
  checkClaimTexts(blocks(tree));
}
function checkClaimTexts(texts) {
  for (const text of texts) {
    // The device-consent statement is explicitly scoped, not a blanket claim.
    const scoped = text.startsWith("Device preferences:") ? text.replace("This data never leaves your device.", "") : text;
    for (const pattern of prohibited) assert.doesNotMatch(scoped, pattern, `Misleading privacy claim: ${text}`);
  }
}

// These static templates have no dynamic policy prose. Ignore non-content
// elements and comments; preserve block boundaries while flattening inline tags.
function htmlBlocks(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(?:p|li|div|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:amp|nbsp|quot|apos|#39|#x27);/gi, (entity) => ({
      "&amp;": "&", "&nbsp;": " ", "&quot;": '"', "&apos;": "'", "&#39;": "'", "&#x27;": "'",
    })[entity.toLowerCase()])
    .split("\n").map(normalize).filter(Boolean);
}
function checkPublicNotice(html, kind) {
  const texts = htmlBlocks(html);
  checkClaimTexts(texts);
  const requireText = (pattern, message) => assert.ok(texts.some((text) => pattern.test(text)), message);
  requireText(/PostHog.*Umami/i, `${kind}: disclose native and web analytics`);
  requireText(/analytics preference does not currently control/i, `${kind}: explain the saved preference`);
  if (kind === "privacy-policy") {
    requireText(/required date of birth.*birthday rewards.*Square customer record/i, "Public privacy: required birthday and purpose");
    requireText(/send your name, email, phone number where provided and date of birth.*Square customer record.*sync birthday changes/i, "Public privacy: Square customer fields and updates");
    requireText(/birthday does not verify your age; separate ID checks still apply/i, "Public privacy: birthday is not age verification");
  } else {
    requireText(/date of birth.*shared with Square for linked customer records/i, "Public cookies: birthday sharing with Square");
    assert.match(html, /<a\s+href=["']\/privacy-policy["'][^>]*>\s*Privacy Policy\s*<\/a>/i, "Public cookies: working privacy link");
  }
}
for (const kind of ["privacy-policy", "cookie-policy"]) {
  const html = readFileSync(path.join(__dirname, "../../api-server/src/templates", `${kind}.html`), "utf8");
  test(`public ${kind}: birthday, Square and analytics disclosures remain consistent`, () => checkPublicNotice(html, kind));
  test(`public ${kind}: contradictory visible copy fails the release check`, () => {
    for (const claim of ["We do not share your personal data.", "No tracking.", "Date of birth is used for age verification."]) {
      assert.throws(() => checkPublicNotice(html.replace("</body>", `<p>${claim}</p></body>`), kind), /Misleading privacy claim/);
    }
    checkPublicNotice(html.replace("</body>", "<!-- We never share data. --></body>"), kind);
  });
}
const trees = Object.fromEntries(Object.entries(files).map(([key, file]) => [
  key, parse(readFileSync(path.join(__dirname, "..", file), "utf8")),
]));

test("consent banner discloses required birthday, Square customer sharing and analytics", () => {
  requiresCopy(trees.banner, /required date of birth/i, "Banner must disclose required date of birth");
  requiresCopy(trees.banner, /share customer details, including birthdays, with Square for customer records/i, "Banner must disclose Square customer-record sharing");
  requiresCopy(trees.banner, /usage analytics/i, "Banner must disclose analytics");
});

test("privacy policy explains required birthday, its purpose and shared Square fields", () => {
  requiresCopy(trees.privacy, /Customer accounts:.*required date of birth.*birthday rewards.*synced to your linked Square customer record/i, "Account collection and birthday use must remain disclosed");
  requiresCopy(trees.privacy, /Square.*We send your name, email, phone number where provided, and date of birth.*Square customer record.*sync birthday changes/i, "Square disclosure must cover customer fields and birthday updates, not just payments");
  requiresCopy(trees.privacy, /birthday does not verify your age; separate ID checks still apply to alcohol purchases/i, "Birthday is not age verification");
});

test("cookie policy discloses off-device sharing and both analytics providers", () => {
  requiresCopy(trees.cookies, /usage events.*identifier.*PostHog.*Umami/i, "Cookie-free must not imply analytics-free");
  requiresCopy(trees.cookies, /Customer details, including your date of birth, are also shared with Square for linked customer records/i, "Cookie policy must disclose Square sharing");
  for (const key of ["privacy", "cookies"]) {
    requiresCopy(trees[key], /analytics preference.*does not currently control.*usage reporting/i, `${key}: do not imply the saved preference disables reporting`);
  }
});

test("registration and profile editing disclose required birthday and Square sharing", () => {
  requiresCopy(trees.account, /^Date of Birth \(required\)$/i, "Registration must label date of birth as required");
  requiresCopy(trees.account, /Required for your customer record and shared with Square.*Under-18s can join; ID checks still apply to alcohol purchases/i, "Registration must explain sharing without implying age verification");
  requiresCopy(trees.account, /Date of birth is required and shared with your linked Square customer record/i, "Profile editing must retain its disclosure");
});

for (const [name, tree] of Object.entries(trees)) {
  test(`${name}: no blanket no-sharing/no-tracking or misleading birthday claims`, () => checkClaims(tree));
}

test("privacy links remain wired in the banner, registration and account", () => {
  assert.equal(privacyLinks(trees.banner).length, 1, "Banner privacy link");
  assert.equal(privacyLinks(trees.account).length, 2, "Registration and account privacy links");
  assert.ok(trees.privacy.statements.some((node) =>
    ts.isFunctionDeclaration(node) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)),
  "Privacy policy route must retain a default screen export");
});

test("guards reject representative historical contradictions without rejecting qualified statements", () => {
  for (const text of [
    "We do not share your personal data.", "No third-party tracking.",
    "No tracking.", "We never track you.", "No third-party sharing.",
    "Your data never leaves your device.", "Date of birth (optional)",
    "Date of birth is used for age verification.",
    "Your birthday is required to verify your age.",
  ]) {
    const tree = parse(`<Text>${text}</Text>`);
    assert.throws(() => checkClaims(tree), undefined, `Must reject: ${text}`);
  }
  checkClaims(parse(`<Text>We do not sell your personal data. Providing a birthday does not verify your age; separate ID checks still apply.</Text>`));
  assert.throws(() => requiresCopy(parse(`// required date of birth\n<Text>Hello</Text>`), /required date of birth/, "Missing disclosure"));
  assert.equal(privacyLinks(parse(`<Text onPress={() => router.push("/wrong")}>Privacy Policy</Text>`)).length, 0);
});
