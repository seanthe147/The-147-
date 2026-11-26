import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import jsQR from "jsqr";
import { registerAppDownload, DOWNLOAD_URL, APPLE_STORE, GOOGLE_STORE } from "./app-download.ts";

test("download routes select stores, avoid caching, and preserve manual choice", async () => {
  const app = express();
  registerAppDownload(app, readFileSync(new URL("../../the-147/server/templates/public-route.html", import.meta.url), "utf8"),
    fileURLToPath(new URL("./templates/download", import.meta.url)));
  const server = app.listen(0);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  try {
    for (const [ua, destination] of [
      ["iPhone", APPLE_STORE], ["iPad", APPLE_STORE], ["iPod", APPLE_STORE],
      ["Android", GOOGLE_STORE], ["Windows", null], ["Macintosh", null], ["", null],
    ] as const) {
      const response = await fetch(`${base}/api/download?redirect=https://evil.example`, { headers: { "user-agent": ua }, redirect: "manual" });
      assert.equal(response.status, destination ? 302 : 200);
      assert.equal(response.headers.get("location"), destination);
      assert.match(response.headers.get("cache-control")!, /no-store/);
      assert.match(response.headers.get("vary")!, /User-Agent/);
      if (!destination) {
        const html = await response.text();
        assert.ok(html.includes(APPLE_STORE));
        assert.ok(html.includes(GOOGLE_STORE));
        assert.ok(html.includes("navigator.maxTouchPoints > 1"));
        assert.ok(!html.includes("PLACEHOLDER"));
        const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)![1];
        for (const touches of [0, 5]) {
          let redirect: string | undefined;
          runInNewContext(script, {
            navigator: { userAgent: ua, maxTouchPoints: touches },
            location: { replace(url: string) { redirect = url; } },
          });
          assert.equal(redirect, ua === "Macintosh" && touches > 1 ? APPLE_STORE : undefined);
        }
      }
    }
    const manual = await fetch(`${base}/api/download?manual=1`, { headers: { "user-agent": "iPhone" }, redirect: "manual" });
    assert.equal(manual.status, 200);
    assert.ok(!(await manual.text()).includes("location.replace"));
    for (const ext of ["png", "svg"]) {
      const response = await fetch(`${base}/api/download/qr.${ext}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-disposition")!, /attachment/);
      const image = sharp(Buffer.from(await response.arrayBuffer()));
      const { data, info } = await image.resize(1000, 1000).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
      assert.equal(decoded?.data, DOWNLOAD_URL, `${ext} decodes to permanent URL`);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
