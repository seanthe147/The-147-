import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";

// Execute the actual handler with isolated service doubles. This deliberately
// avoids importing startup jobs, the application DB, or any provider credentials.
const routes = readFileSync("src/routes/routes.ts", "utf8");
const start = routes.indexOf('  app.get("/api/loyalty/me",');
const end = routes.indexOf("  // ── Staff: read/update loyalty", start);
assert.ok(start >= 0 && end > start);
const handlerJs = transformSync(routes.slice(start, end), { loader: "ts" }).code;

async function request({ birthday = true, balanceFails = false, markerFails = false } = {}) {
  let handler!: (req: any, res: any) => Promise<void>;
  let credits = 0, balanceReads = 0, status = 200, body: any;
  const account = { id: "main", balance: 100, lifetime_points: 1000 };
  const customer = { id: 10, phone: "07700000000", dateOfBirth: "2000-01-01", lastBirthdayBonusYear: null };
  const now = new Date();
  const storage = {
    getCustomerById: async () => customer,
    setLastBirthdayBonusYear: async () => {
      if (markerFails) throw new Error("fixture marker failure");
    },
  };
  const square = {
    isConfigured: () => true,
    getLoyaltyProgram: async () => ({ id: "program", status: "ACTIVE" }),
    adjustLoyaltyPoints: async (_id: string, _bonus: number, _reason: string, key: string) => {
      assert.equal(key, `birthday-10-${now.getFullYear()}`);
      credits++;
    },
    getLoyaltyAccount: async () => {
      balanceReads++;
      assert.equal(credits, 1, "balance read must follow credit");
      if (balanceFails) throw new Error("fixture balance unavailable");
      return { ...account, balance: 150 };
    },
    searchLoyaltyEvents: async () => ["birthday-event"],
    searchIssuedRewards: async () => ["reward"],
  };
  new Function("app", "customerAuth", "storage", "square", "readLoyalty", "loadLoyaltyConfig", "birthdayWindowForYear", "console", handlerJs)(
    { get: (_path: string, _auth: unknown, captured: typeof handler) => { handler = captured; } },
    null, storage, square,
    async () => ({ account: { ...account }, events: [], rewards: [] }),
    async () => ({ birthdayBonus: 50 }),
    () => birthday ? { start: new Date(now.getTime() - 1000), end: new Date(now.getTime() + 60_000), thisYearBirthday: now } : null,
    { error: () => {} },
  );
  const res = {
    status(code: number) { status = code; return res; },
    json(value: unknown) { body = value; return res; },
  };
  await handler({ customerId: 10 }, res);
  return { status, body, credits, balanceReads };
}

test("loyalty handler returns post-birthday-credit balance, events and rewards", async () => {
  const result = await request();
  assert.equal(result.status, 200);
  assert.equal(result.body.account.balance, 150);
  assert.equal(result.body.birthday.bonusAwardedThisYear, true);
  assert.deepEqual(result.body.events, ["birthday-event"]);
  assert.equal(result.balanceReads, 1);
});

test("loyalty handler does not fabricate a balance if the post-credit fetch fails", async () => {
  const result = await request({ balanceFails: true });
  assert.equal(result.status, 500);
  assert.equal(result.body.account, undefined);
});

test("birthday credit remains visible even if persisting the annual marker fails", async () => {
  const result = await request({ markerFails: true });
  assert.equal(result.body.account.balance, 150);
  assert.equal(result.body.birthday.bonusAwardedThisYear, true);
});

test("ordinary loyalty reads do not repeat balance or credit requests", async () => {
  const result = await request({ birthday: false });
  assert.equal(result.body.account.balance, 100);
  assert.equal(result.credits, 0);
  assert.equal(result.balanceReads, 0);
});

test("far-future fixtures cannot overflow the browser timer into a request loop", () => {
  const dashboard = readFileSync("src/templates/staff-dashboard.html", "utf8");
  const start = dashboard.indexOf("  function scheduleFixturesRefresh(");
  const end = dashboard.indexOf("  // Live polling for the Orders", start);
  assert.ok(start >= 0 && end > start);
  let delay = 0;
  new Function("setTimeout", "clearTimeout", "Date", `
    let fixturesPollTimeout = null;
    function loadFixturesBar() {}
    ${dashboard.slice(start, end)}
    scheduleFixturesRefresh([{ kickoffMs: new Date("2099-01-01").getTime() }]);
  `)(
    (_callback: () => void, ms: number) => { delay = ms; return 1; },
    () => {}, Date,
  );
  assert.ok(delay > 0 && delay <= 2 ** 31 - 1, "refresh delay must fit the browser timer range");
  assert.equal(delay, 4 * 60 * 60 * 1000, "preserve the incoming four-hour freshness cap");
});
