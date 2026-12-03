// No database, provider credentials or native builds required.
// node --experimental-strip-types --test artifacts/api-server/scripts/public-brand.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import vm from "node:vm";
import express from "express";
import sharp from "sharp";
import { registerPublicBrandAssets } from "../src/public-brand.ts";
import { registerAppDownload } from "../src/app-download.ts";

const appRoot = fileURLToPath(new URL("../../the-147/", import.meta.url));
const brandDir = `${appRoot}public/assets/brand`;
const appRequire = createRequire(`${appRoot}package.json`);
const routes = ["/", "/book", "/membership", "/events", "/order", "/loyalty", "/about", "/contact", "/rewards"];
const policies = ["membership-page", "privacy-policy", "terms-of-service", "cookie-policy", "cancellation-policy", "gdpr-rights", "landing-page"];

function meta(html, name) {
  return html.match(new RegExp(`(?:property|name)="${name}" content="([^"]+)"`))?.[1];
}

function assertHead(html, base) {
  const head = html.split("</head>")[0];
  assert.ok(!head.includes("PLACEHOLDER"), "no unresolved head substitutions");
  assert.equal(meta(head, "og:image"), `${base}/assets/brand/social-card.jpg`);
  assert.equal(meta(head, "twitter:image"), meta(head, "og:image"));
  assert.equal(meta(head, "twitter:card"), "summary_large_image");
  assert.equal(meta(head, "og:image:width"), "1200");
  assert.equal(meta(head, "og:image:height"), "630");
  assert.ok(meta(head, "og:image:alt").includes("147"));
  assert.ok(meta(head, "twitter:image:alt").includes("147"));
  assert.ok(head.includes(`href="${base}/assets/brand/favicon.png"`));
}

async function assertAsset(response, name) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), name.endsWith(".png") ? /image\/png/ : /image\/jpeg/);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.deepEqual(bytes, readFileSync(`${brandDir}/${name}`));
  const { width, height } = await sharp(bytes).metadata();
  assert.deepEqual([width, height], name.endsWith(".png") ? [192, 192] : [1200, 630]);
}

for (const basePath of ["", "/venue"]) {
  test(`standalone production HTML and assets work at ${basePath || "/"}`, async (t) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    const child = spawn(process.execPath, [`${appRoot}server/serve.js`], {
      env: { ...process.env, PORT: String(port), BASE_PATH: basePath },
      stdio: ["ignore", "pipe", "pipe"],
    });
    t.after(async () => {
      if (child.exitCode === null) {
        child.kill();
        await once(child, "exit");
      }
    });
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(() => { throw new Error("Standalone server exited before startup"); }),
    ]);
    const local = `http://127.0.0.1:${port}${basePath}`;
    const canonicalBase = `https://sharing.example.test${basePath}`;
    for (const route of routes) {
      const response = await fetch(`${local}${route}`, {
        headers: { "x-forwarded-host": "sharing.example.test", "x-forwarded-proto": "https" },
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /text\/html/);
      assertHead(await response.text(), canonicalBase);
    }
    for (const name of ["favicon.png", "social-card.jpg"]) {
      await assertAsset(await fetch(`${local}/assets/brand/${name}`), name);
    }
    assert.equal((await fetch(`${local}/assets/brand/missing.png`)).status, 404);
  });
}

test("Express serves the same assets and its shared download template has resolved metadata", async (t) => {
  const app = express();
  registerPublicBrandAssets(app, brandDir);
  registerAppDownload(app, readFileSync(`${appRoot}server/templates/public-route.html`, "utf8"), brandDir);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const name of ["favicon.png", "social-card.jpg"]) {
    await assertAsset(await fetch(`${base}/assets/brand/${name}`), name);
  }
  const response = await fetch(`${base}/api/download?manual=1`);
  assertHead(await response.text(), "https://the147bradford.replit.app");
  assert.match(response.headers.get("content-security-policy"), /img-src 'self'/);
  for (const policy of policies) {
    const template = readFileSync(new URL(`../src/templates/${policy}.html`, import.meta.url), "utf8");
    assert.match(template.split("</head>")[0], /rel="icon"[^>]+href="\/assets\/brand\/favicon.png"/);
  }
});

test("Expo web HTML emits absolute image URLs and base-path-aware icons before JavaScript runs", () => {
  const ts = appRequire("typescript");
  const source = readFileSync(`${appRoot}app/+html.tsx`, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const { renderToStaticMarkup } = appRequire("react-dom/server");
  const React = appRequire("react");
  for (const basePath of ["/", "/venue/"]) {
    const exports = {};
    vm.runInNewContext(compiled, {
      exports,
      URL,
      process: { env: { EXPO_PUBLIC_DOMAIN: "sharing.example.test", BASE_PATH: basePath } },
      require: (name) => name === "expo-router/html"
        ? { ScrollViewStyleReset: () => null }
        : appRequire(name),
    });
    const html = renderToStaticMarkup(React.createElement(exports.default));
    assertHead(html, `https://sharing.example.test${basePath.replace(/\/+$/, "")}`);
  }
  // Expo copies public/ into its web output. Both files must be committed,
  // rather than relying on a native bundle's hashed asset location.
  for (const name of ["favicon.png", "social-card.jpg"]) {
    assert.ok(readFileSync(`${brandDir}/${name}`).length > 0);
  }
});
