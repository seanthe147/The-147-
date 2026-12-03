import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright";

// These callbacks run inside Chromium; the API project's TS libraries are Node-only.
declare const window: any;
declare const document: any;
declare function getComputedStyle(node: any): any;

const html = readFileSync(new URL("./templates/staff-dashboard.html", import.meta.url), "utf8");
const start = html.indexOf("  let ordersFetchSeq=0;");
const end = html.indexOf("  /* ── Banner Management", start);
assert.ok(start > 0 && end > start);
// Execute the actual shared renderer and mark-paid handler, with fixture-only API responses.
const script = html.slice(start, end).replace(/  window\.(cancelOrder|refundOrder|advanceOrder|revertOrder)=.*;\n/g, "");
const items = [
  { name: "House Gin", quantity: 1, modifiers: ["Tonic", "Dash of lime"] },
  { name: "House Gin", quantity: 1, modifiers: [{ name: "Lemonade", price: 0, catalogObjectId: "free" }, { name: "Extra ice", price: 0 }] },
  { name: 'Gin <img src=x onerror="window.injected=true"> & "special"', quantity: 2,
    modifiers: ['<script>window.injected=true</script> & tonic', { name: "A very long mixer name ".repeat(15), price: 0 }] },
  { name: "Legacy lager", quantity: 3 },
  { name: "No additions", quantity: 1, modifiers: [null, {}, 12, "", { name: 42 }] },
];
const customerName = '<img src=x onerror="window.injected=true"> O\'Brien & "Friends"';
const tableNote = 'Table "7" O\'Brien \\ & <svg onload="window.injected=true"></svg>\n&#39; &quot;';

test("customer and table text stays literal and actions retain exact arguments after refresh", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="ordersTableWrap"></div>');
    await page.evaluate(({ customerName, tableNote }) => {
      const w = window as any;
      w.el = (id: string) => document.getElementById(id);
      w.esc = (value: unknown) => { const d = document.createElement("div"); d.textContent = String(value ?? ""); return d.innerHTML; };
      w.ORDER_STATUS = {
        pending: { cls: "", label: "Pending" }, paid: { cls: "", label: "Paid" },
        ready: { cls: "", label: "Ready" },
      };
      w.orders = ["pending", "pending", "paid", "ready", "ready"].map((status, index) => ({
        id: index + 10, status, paymentMethod: index === 0 ? "counter" : "card",
        customerName, tableNote: index === 4 ? "" : tableNote,
        totalPence: 1234 + index, itemsJson: "[]", createdAt: new Date().toISOString(),
      }));
      w.api = async () => new Response(JSON.stringify(w.orders), { status: 200 });
      w.calls = [];
      for (const action of ["cancelOrder", "refundOrder", "advanceOrder", "revertOrder"]) {
        w[action] = (...args: unknown[]) => w.calls.push([action, ...args]);
      }
    }, { customerName, tableNote });
    await page.addScriptTag({ content: script });
    for (let refresh = 0; refresh < 2; refresh++) {
      await page.evaluate(() => (window as any).loadOrders({ silent: true }));
      assert.equal(await page.locator("#ordersTableWrap img, #ordersTableWrap svg, #ordersTableWrap script").count(), 0);
      assert.equal(await page.locator("#ordersTableWrap button[onclick]").count(), 0);
      const cells = page.locator(".bk-table tbody tr").first().locator("td");
      assert.equal(await cells.nth(1).textContent(), tableNote);
      assert.equal(await cells.nth(4).textContent(), customerName);
      assert.ok((await page.locator("#ordersTableWrap > div").first().textContent())?.includes(`${customerName} · ${tableNote}`));
      await page.getByRole("button", { name: "Cancel", exact: true }).nth(0).click();
      await page.getByRole("button", { name: "Cancel", exact: true }).nth(1).click();
      await page.getByRole("button", { name: "Refund", exact: true }).click();
      await page.getByRole("button", { name: "Delivered", exact: true }).click();
      await page.getByRole("button", { name: "Collected", exact: true }).click();
      await page.getByRole("button", { name: "Undo", exact: true }).first().click();
      assert.deepEqual(await page.evaluate(() => (window as any).calls.splice(0)), [
        ["cancelOrder", 10, tableNote, 1234],
        ["cancelOrder", 11, tableNote, 1235],
        ["refundOrder", 12, tableNote, 1236],
        ["advanceOrder", 13, "delivered", "Delivered"],
        ["advanceOrder", 14, "collected", "Collected"],
        ["revertOrder", 13, "Ready"],
      ]);
      assert.equal(await page.evaluate(() => (window as any).injected), undefined);
    }
    await page.evaluate(async () => {
      const w = window as any;
      w.orders[1].customerName = null;
      w.orders[1].tableNote = null;
      await w.loadOrders();
    });
    const fallbackCells = page.locator(".bk-table tbody tr").first().locator("td");
    assert.equal(await fallbackCells.nth(1).textContent(), "—");
    assert.equal(await fallbackCells.nth(4).textContent(), "Guest");
    await page.getByRole("button", { name: "Cancel", exact: true }).nth(1).click();
    assert.deepEqual(await page.evaluate(() => (window as any).calls), [["cancelOrder", 11, "", 1235]]);
  } finally {
    await browser.close();
  }
});

test("both KDS views preserve modifiers, escape text, wrap, and retain status controls", async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent(`<style>${html.match(/<style>([\s\S]*?)<\/style>/)![1]}</style><div id="ordersTableWrap"></div>`);
    await page.evaluate((fixtureItems) => {
      const w = window as any;
      w.requests = [];
      w.el = (id: string) => document.getElementById(id);
      w.esc = (value: unknown) => { const d = document.createElement("div"); d.textContent = String(value ?? ""); return d.innerHTML; };
      w.ORDER_STATUS = { paid: { cls: "pill-green", label: "Paid" }, pending: { cls: "pill-amber", label: "Pending" } };
      w.orders = ["paid", "pending"].map((status, index) => ({
        id: index + 1, ticketNumber: index + 1, status, paymentMethod: "counter",
        itemsJson: JSON.stringify(fixtureItems), totalPence: 1500, createdAt: new Date().toISOString(),
      }));
      w.api = async (url: string, opts?: any) => {
        w.requests.push({ url, method: opts?.method });
        if (url.endsWith("/mark-paid")) w.orders[1].status = "paid";
        return new Response(JSON.stringify(w.orders), { status: 200 });
      };
      w.advanceOrder = (...args: unknown[]) => { w.advanceArgs = args; };
      w.confirm = () => true;
    }, items);
    await page.addScriptTag({ content: script });
    for (const width of [1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => (window as any).loadOrders());
      assert.equal(await page.locator(".kds-items").count(), 2);
      for (const container of await page.locator(".kds-items").all()) {
        const rows = container.locator(".kds-item");
        assert.equal(await rows.count(), 5);
        assert.deepEqual(await rows.nth(0).locator("li").allTextContents(), ["Tonic", "Dash of lime"]);
        assert.deepEqual(await rows.nth(1).locator("li").allTextContents(), ["Lemonade", "Extra ice"]);
        assert.equal(await rows.nth(2).locator(".kds-item-name").textContent(), `2× ${items[2].name}`);
        assert.equal(await rows.nth(2).locator("li").first().textContent(), items[2].modifiers![0]);
        assert.equal(await rows.nth(3).textContent(), "3× Legacy lager");
        assert.equal(await rows.nth(4).locator("li").count(), 0);
        assert.equal(await container.locator("img,script").count(), 0);
        assert.doesNotMatch(await container.textContent() || "", /\[object Object\]/);
        assert.equal(await container.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
        assert.equal(await rows.nth(2).locator("li").last().evaluate(node => {
          const style = getComputedStyle(node);
          return style.whiteSpace === "normal" && node.getBoundingClientRect().height > parseFloat(style.lineHeight) * 2;
        }), true);
      }
      assert.equal(await page.evaluate(() => (window as any).injected), undefined);
    }
    await page.getByRole("button", { name: "Start preparing" }).click();
    assert.deepEqual(await page.evaluate(() => (window as any).advanceArgs), [1, "preparing", "Start preparing"]);
    await page.getByRole("button", { name: "Mark Paid", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll(".bk-table .kds-items").length === 2);
    assert.equal(await page.getByRole("button", { name: "Start preparing" }).count(), 2);
    assert.ok((await page.evaluate(() => (window as any).requests)).some((r: any) => r.url === "/api/staff/orders/2/mark-paid" && r.method === "POST"));
    await page.evaluate(async () => {
      const w = window as any;
      w.orders[0].status = "ready"; w.orders[0].tableNote = "COLLECT";
      w.orders[1].status = "ready"; w.orders[1].tableNote = "Table 12";
      await w.loadOrders();
    });
    for (const width of [1024, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.getByTestId("kds-collection").textContent(), "COLLECT");
      assert.equal(await page.getByRole("button", { name: "Delivered", exact: true }).count(), 1);
      await page.getByRole("button", { name: "Collected", exact: true }).click();
      assert.deepEqual(await page.evaluate(() => (window as any).advanceArgs), [1, "collected", "Collected"]);
    }
    // Malformed and missing legacy payloads must not break the whole order list.
    for (const payload of [null, "invalid JSON", "{}", "[]"]) {
      await page.evaluate(async value => { const w = window as any; w.orders[0].itemsJson = value; await w.loadOrders(); }, payload);
      assert.equal(await page.locator(".bk-table .kds-items").first().textContent(), "—");
    }
  } finally {
    await browser.close();
  }
});
