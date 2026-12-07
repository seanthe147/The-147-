// Standalone fixture server. Do not import the real API, database or payment modules.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import pathUtil from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import { randomBytes, createHash } from "node:crypto";
import { menu } from "./menu.mjs";
import { createLiveMenuLoader } from "./live-menu.mjs";
import { createOpeningHoursLoader } from "./opening-hours.mjs";

export const API_PATH = "/kiosk-trial/api";
export const TRIAL_MEMBER_REFERENCE = "147-TRIAL-MEMBER-123456";
export const TRIAL_REWARDS_REFERENCE = "147-TRIAL-REWARDS-123456";
export const scenarios = [
  "normal", "kitchen-closed", "bar-closed", "ordering-paused",
  "terminal-offline", "server-error", "timeout",
  "payment-pending", "lost-checkout-reply", "terminal-ambiguous",
];

const trialOpeningHours = {
  days: [
    { day: "Monday", hours: "10:00am - 12:00am" },
    { day: "Tuesday", hours: "10:00am - 12:00am" },
    { day: "Wednesday", hours: "10:00am - 12:00am" },
    { day: "Thursday", hours: "10:00am - 12:00am" },
    { day: "Friday", hours: "10:00am - 1:00am" },
    { day: "Saturday", hours: "10:00am - 1:00am" },
    { day: "Sunday", hours: "10:00am - 12:00am" },
  ],
};

export function createTrialServer({
  loadMenu = async () => menu,
  menuSource = "sample",
  loadOpeningHours = async () => trialOpeningHours,
} = {}) {
  let scenario = "normal";
  let provider = "square";
  let ticket = 9000;
  let orderCount = 0;
  let redeemed = false;
  const attempts = new Map();
  const digest = value => createHash("sha256").update(value).digest("hex");
  const pendingPayment = () => ["payment-pending", "lost-checkout-reply", "terminal-ambiguous"].includes(scenario);
  const publicCheckout = result => {
    if (!result || !pendingPayment()) return result;
    const { receipt, ...pending } = result;
    return pending;
  };
  const sockets = new Set();
  const json = (res, status, body) => {
    if (res.trialAttempt?.state === "processing") {
      res.trialAttempt.state = status === 200 ? "accepted" : status === 202 ? "uncertain" : "rejected";
      if (body.appOrderId) res.trialAttempt.result = body;
    }
    if (res.dropCheckoutReply && status === 200 && body.appOrderId) {
      res.destroy();
      return;
    }
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body.appOrderId ? publicCheckout(body) : body));
  };
  const status = () => ({
    enabled: scenario !== "ordering-paused",
    kitchenOpen: scenario !== "kitchen-closed",
    barOpen: scenario !== "bar-closed",
    reason: "Trial: ordering is paused",
    kitchenReason: "Trial: kitchen is closed",
    barReason: "Trial: bar is closed",
  });
  const state = () => ({ mode: "kiosk-trial", simulated: true, livePayments: false, menuSource, scenario, provider, orderCount });
  async function catalog(res) {
    try { return await loadMenu(); } catch {
      json(res, 503, { message: "Live menu unavailable. Please try again; checkout remains simulated." });
      return null;
    }
  }
  async function body(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16_384) throw new Error("Body too large");
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  }
  const server = createServer(async (req, res) => {
    res.setHeader("X-Kiosk-Trial", "simulation-only");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const url = new URL(req.url, "http://trial.invalid");
      const path = url.pathname;
      if (req.method === "GET" && path.startsWith("/kiosk-trial/app/")) {
        const root = fileURLToPath(new URL("../../../generated-artifacts/kiosk-trial-web/", import.meta.url));
        const relative = decodeURIComponent(path.slice("/kiosk-trial/app/".length));
        let file = pathUtil.resolve(root, relative || "index.html");
        if (!file.startsWith(root)) return json(res, 404, { message: "Trial file not found" });
        try {
          if (!(await stat(file)).isFile()) file = pathUtil.join(root, "index.html");
        } catch {
          if (pathUtil.extname(file)) return json(res, 404, { message: "Trial asset not found" });
          // Static Expo trials cannot reliably hydrate a cold /menu route.
          // Start at the root; the root payment provider restores any pending
          // attempt before permitting another checkout.
          res.writeHead(302, { Location: "/kiosk-trial/app/", "Cache-Control": "no-store" });
          return res.end();
        }
        const mime = {
          ".html": "text/html; charset=utf-8", ".js": "text/javascript",
          ".css": "text/css", ".png": "image/png", ".ttf": "font/ttf", ".woff": "font/woff",
          ".svg": "image/svg+xml", ".ico": "image/x-icon",
        }[pathUtil.extname(file)] || "application/octet-stream";
        try {
          const content = await readFile(file);
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
          return res.end(content);
        } catch { return json(res, 503, { message: "Build the trial web preview first" }); }
      }
      if (req.method === "GET" && path === "/kiosk-trial/") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'",
        });
        return res.end(await readFile(new URL("./panel.html", import.meta.url)));
      }
      if (req.method === "GET" && path === "/kiosk-trial/panel.js") {
        res.writeHead(200, { "Content-Type": "text/javascript" });
        return res.end(await readFile(new URL("./panel.js", import.meta.url)));
      }
      if (req.method === "GET" && path === `${API_PATH}/healthz`) return json(res, 200, state());
      if (req.method === "POST" && path === `${API_PATH}/control`) {
        // Require same-origin requests from the panel. No CORS, credential or proxy forwarding.
        if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
          return json(res, 403, { message: "Cross-origin controls are not allowed" });
        }
        const value = await body(req);
        if (!scenarios.includes(value.scenario) || !["square", "teya"].includes(value.provider)) {
          return json(res, 400, { message: "Unknown trial scenario or terminal provider" });
        }
        scenario = value.scenario;
        provider = value.provider;
        if (value.reset === true) { orderCount = 0; redeemed = false; attempts.clear(); }
        return json(res, 200, state());
      }
      if (!path.startsWith(`${API_PATH}/`)) return json(res, 404, { message: "Trial route not found" });
      // Identity remains readable during failure scenarios, so a trial client never
      // treats a failure as a reason to fall back to the real API.
      if (scenario === "server-error") return json(res, 503, { message: "Simulated test server failure" });
      if (scenario === "timeout") {
        const timer = setTimeout(() => json(res, 504, { message: "Simulated network timeout" }), 30_000);
        res.on("close", () => clearTimeout(timer));
        return;
      }
      if (req.method === "POST" && path === `${API_PATH}/orders/kiosk-attempt`) {
        const attemptToken = randomBytes(32).toString("hex");
        attempts.set(digest(attemptToken), { state: "ready", result: null, requestHash: null });
        return json(res, 200, { attemptToken });
      }
      if (req.method === "POST" && ["/orders/kiosk-recovery", "/orders/kiosk-attempt/close", "/orders/kiosk-receipt"]
        .some(route => path === `${API_PATH}${route}`)) {
        const value = await body(req);
        if (path.endsWith("/kiosk-receipt")) {
          const row = [...attempts.values()].find(a => a.result?.appOrderId === value.orderId &&
            a.result?.receiptToken === value.receiptToken);
          if (!row) return json(res, 404, { message: "Unknown simulated receipt" });
          return json(res, 200, pendingPayment() ? { status: "pending" } : { status: "paid", receipt: row.result.receipt });
        }
        const row = typeof value.attemptToken === "string" && /^[a-f0-9]{64}$/.test(value.attemptToken)
          ? attempts.get(digest(value.attemptToken)) : null;
        if (!row) return json(res, 404, { message: "Unknown simulated attempt. Ask staff." });
        if (path.endsWith("/close")) {
          if (!["ready", "rejected", "closed"].includes(row.state)) {
            return json(res, 409, { message: "Check the original payment. Do not pay again." });
          }
          row.state = "closed";
          return json(res, 200, { closed: true });
        }
        return json(res, 200, {
          state: row.state, paymentStatus: row.result && !pendingPayment() ? "paid" : "pending",
          ...(row.result ? { checkout: publicCheckout(row.result) } : {}),
          message: ["ready", "rejected", "closed"].includes(row.state)
            ? "No card payment was requested. Return to your basket."
            : "Check the original simulated payment. Do not pay again.",
        });
      }
      if (req.method === "GET" && path === `${API_PATH}/menu`) {
        const currentMenu = await catalog(res);
        if (currentMenu) return json(res, 200, currentMenu);
        return;
      }
      if (req.method === "GET" && path === `${API_PATH}/opening-hours`) {
        try {
          return json(res, 200, await loadOpeningHours());
        } catch {
          return json(res, 503, { message: "Opening hours are unavailable in this trial." });
        }
      }
      if (req.method === "GET" && path === `${API_PATH}/ordering-status`) return json(res, 200, status());
      if (req.method === "POST" && path === `${API_PATH}/kiosk/redeem-prize-code`) {
        const value = await body(req);
        if (value.code !== "TRIAL147" || redeemed) return json(res, 404, { message: "Trial code not found or already redeemed" });
        redeemed = true;
        return json(res, 200, { prizeName: "Simulated free drink", customerName: null, simulated: true });
      }
      if (req.method === "POST" && path === `${API_PATH}/orders/kiosk-customer`) {
        const value = await body(req);
        if (![TRIAL_MEMBER_REFERENCE, TRIAL_REWARDS_REFERENCE].includes(value.reference)) {
          return json(res, 404, { message: "Trial accepts simulated customer codes only. No real customer was looked up." });
        }
        return json(res, 200, {
          eligible: true, discountPercent: value.reference === TRIAL_MEMBER_REFERENCE ? 10 : 0,
          loyaltyEligible: value.reference === TRIAL_REWARDS_REFERENCE, simulated: true,
        });
      }
      if (req.method === "POST" && path === `${API_PATH}/orders/kiosk-member-discount`) {
        const value = await body(req);
        if (value.reference !== TRIAL_MEMBER_REFERENCE) {
          return json(res, 404, { message: "We couldn’t verify a member discount. Please ask staff for help." });
        }
        return json(res, 200, { eligible: true, discountPercent: 10, simulated: true });
      }
      if (req.method === "POST" && path === `${API_PATH}/orders/kiosk-checkout`) {
        const value = await body(req);
        const attempt = typeof value.attemptToken === "string" ? attempts.get(digest(value.attemptToken)) : null;
        if (!attempt) return json(res, 428, {
          message: !value.attemptToken
            ? "This kiosk trial app needs an update before checkout. Ask staff to install the latest trial APK. No test order was created."
            : "This test checkout record is no longer available. Ask staff to check the trial session. No new test order was created.",
        });
        const requestHash = digest(JSON.stringify(value));
        if (attempt.state !== "ready") {
          if (attempt.requestHash && attempt.requestHash !== requestHash) return json(res, 409, { recoveryRequired: true });
          if (attempt.state === "accepted") return json(res, 200, attempt.result);
          return json(res, 202, { recoveryRequired: true, state: attempt.state });
        }
        attempt.state = "processing";
        attempt.requestHash = requestHash;
        res.trialAttempt = attempt;
        const fulfilment = value.fulfilment === undefined ? "table" : value.fulfilment;
        const table = typeof value.tableNumber === "string" ? value.tableNumber.trim() : "";
        if (fulfilment !== "table" && fulfilment !== "collect") {
          return json(res, 400, { message: "Choose Table service or Collect." });
        }
        if (!Array.isArray(value.items) || value.items.length === 0 ||
            typeof value.customerName !== "string" || value.customerName.trim().length < 2 ||
            (fulfilment === "table" && !/^[1-9]\d{0,2}$/.test(table))) {
          return json(res, 400, { message: "Add items, a test name, and choose Collect or enter a table number" });
        }
        if (!status().enabled) return json(res, 503, { message: "Trial: ordering is paused" });
        const memberReference = value.memberReference;
        if (memberReference !== undefined && ![TRIAL_MEMBER_REFERENCE, TRIAL_REWARDS_REFERENCE].includes(memberReference)) {
          return json(res, 409, { message: "We couldn’t confirm that test member. Scan the simulated test code again." });
        }
        const memberDiscountPercent = memberReference === TRIAL_MEMBER_REFERENCE ? 10 : 0;
        const currentMenu = await catalog(res);
        if (!currentMenu) return;
        let totalPence = 0;
        const receiptLines = [];
        let kitchenClosed = false;
        let barClosed = false;
        for (const line of value.items) {
          const category = currentMenu.find(c => c.items.some(i => i.variationId === line.variationId));
          const product = category?.items.find(i => i.variationId === line.variationId);
          if (!product || product.soldOut || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) {
            return json(res, 400, { message: "Invalid or unavailable trial item" });
          }
          if (category.isKitchen && !status().kitchenOpen) kitchenClosed = true;
          if (!category.isKitchen && !status().barOpen) barClosed = true;
          let modifierPrice = 0;
          const seen = new Set();
          if (line.modifiers !== undefined && !Array.isArray(line.modifiers)) {
            return json(res, 400, { message: "Invalid trial modifiers" });
          }
          for (const selected of line.modifiers ?? []) {
            const option = product.modifiers?.flatMap(m => m.options).find(o => o.id === selected.catalogObjectId);
            if (!option || seen.has(option.id)) return json(res, 400, { message: "Invalid trial modifier" });
            seen.add(option.id);
            modifierPrice += option.price;
          }
          const grossLineTotal = (product.price + modifierPrice) * line.quantity;
          const netLineTotal = memberDiscountPercent
            ? grossLineTotal - Math.round(grossLineTotal * memberDiscountPercent / 100)
            : grossLineTotal;
          totalPence += netLineTotal;
          receiptLines.push({
            name: [product.name, product.variationName].filter(Boolean).join(" — "),
            quantity: String(line.quantity),
            totalPence: netLineTotal,
            modifiers: (line.modifiers ?? []).map(selected =>
              product.modifiers.flatMap(list => list.options).find(option => option.id === selected.catalogObjectId).name),
          });
        }
        if (kitchenClosed || barClosed) return json(res, 503, { kitchenClosed, barClosed, message: "Trial: remove items from the closed category" });
        if (scenario === "terminal-offline") return json(res, 503, { terminalUnavailable: true, message: "Simulated terminal unavailable — no charge or real order was created" });
        orderCount++;
        const orderId = ++ticket;
        // Simulation-only capability/results; no names, phones, member codes or real orders.
        const result = {
          appOrderId: orderId, ticketNumber: ticket, terminalCheckoutPushed: true,
          receiptToken: randomBytes(32).toString("hex"),
          terminalProvider: provider, simulated: true, totalPence,
          fulfilment, tableNote: fulfilment === "collect" ? "COLLECT" : `Table ${table}`,
          ...(memberDiscountPercent ? { memberDiscountPercent } : {}),
          memberDiscountApplied: memberDiscountPercent > 0,
          customerLinked: !!memberReference,
          loyaltyEligible: memberReference === TRIAL_REWARDS_REFERENCE,
          memberDiscountEligible: memberDiscountPercent > 0,
          receipt: {
            orderId, ticketNumber: ticket, createdAt: new Date().toISOString(),
            table: fulfilment === "collect" ? "COLLECT" : `Table ${table}`, totalPence, simulated: true, lines: receiptLines,
          },
        };
        if (scenario === "terminal-ambiguous") {
          attempt.result = result;
          return json(res, 202, { recoveryRequired: true, message: "Simulated terminal response lost. Do not pay again." });
        }
        res.dropCheckoutReply = scenario === "lost-checkout-reply";
        return json(res, 200, result);
      }
      return json(res, 404, { message: "Trial route not found; live API fallback is disabled" });
    } catch {
      if (!res.headersSent) json(res, 400, { message: "Invalid trial request" });
    }
  });
  server.on("connection", socket => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
  server.destroyTrialConnections = () => { for (const socket of sockets) socket.destroy(); };
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.env.KIOSK_TRIAL_ENABLED !== "1" || process.env.NODE_ENV === "production") {
    throw new Error("Trial server requires an explicit development-only launch");
  }
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port < 1) throw new Error("PORT must be supplied by the trial workflow");
  const logger = pino();
  const liveMenu = process.env.KIOSK_TRIAL_MENU_SOURCE === "live";
  const server = createTrialServer({
    ...(liveMenu ? { loadMenu: createLiveMenuLoader(), menuSource: "live" } : {}),
    ...(process.env.KIOSK_TRIAL_HOURS_URL
      ? { loadOpeningHours: createOpeningHoursLoader(process.env.KIOSK_TRIAL_HOURS_URL) }
      : {}),
  });
  server.listen(port, "0.0.0.0", () => logger.info({ port, menuSource: liveMenu ? "live" : "sample" }, "Kiosk simulation listening; live ordering and payments disabled"));
  process.on("SIGTERM", () => { server.destroyTrialConnections(); server.close(); });
}
