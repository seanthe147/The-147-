import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import pg from "pg";
import { build } from "esbuild";

const directory = await mkdtemp(path.join(tmpdir(), "wallet-update-pg-"));
const bundleDirectory = await mkdtemp(path.join(process.cwd(), ".wallet-db-test-"));
const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "LD_LIBRARY_PATH"]
  .filter(key => process.env[key]).map(key => [key, process.env[key]]));
let started = false;
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { env, encoding: "utf8", timeout: 90000, ...options });
  assert.equal(result.status, 0, `${command} failed: ${result.stderr ?? ""}`);
  return result;
}
try {
  run("initdb", ["-D", path.join(directory, "data"), "-U", "wallet_test", "--auth=trust", "--no-locale"]);
  run("pg_ctl", ["-D", path.join(directory, "data"), "-l", path.join(directory, "server.log"),
    "-o", `-k ${directory} -c listen_addresses=''`, "-w", "start"]);
  started = true;
  Object.assign(env, { NODE_ENV: "test", ENCRYPTION_KEY: "ab".repeat(32),
    DATABASE_URL: `postgresql://wallet_test@localhost/postgres?host=${encodeURIComponent(directory)}` });
  const pool = new pg.Pool({ host: directory, user: "wallet_test", database: "postgres" });
  try {
    await pool.query("CREATE TABLE customers (id INTEGER PRIMARY KEY); INSERT INTO customers VALUES (1), (2)");
    const exported = run("pnpm", ["--filter", "@workspace/db", "exec", "drizzle-kit", "export", "--config", "./drizzle.config.ts"]);
  const statements = exported.stdout.split(";").filter(statement =>
      /CREATE TABLE "(?:customer_wallet_|customer_google_wallet_)|ALTER TABLE "(?:customer_wallet_|customer_google_wallet_)|CREATE (?:UNIQUE )?INDEX .* ON "(?:customer_wallet_|customer_google_wallet_)/.test(statement));
    assert.ok(statements.length >= 8, "Wallet tables, foreign keys and indexes must come from the actual schema");
    for (const statement of statements) await pool.query(statement);
  } finally { await pool.end(); }
  const dependencies = Object.keys(JSON.parse(await readFile("package.json", "utf8")).dependencies)
    .filter(name => !name.startsWith("@workspace/"));
  const output = path.join(bundleDirectory, "test.mjs");
  await build({ entryPoints: ["src/wallet/update-store.integration.ts"], outfile: output,
    bundle: true, platform: "node", format: "esm", external: dependencies });
  const result = spawnSync(process.execPath, ["--test", output], { env, stdio: "inherit", timeout: 90000 });
  process.exitCode = result.status ?? 1;
} finally {
  if (started) run("pg_ctl", ["-D", path.join(directory, "data"), "-m", "immediate", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
  await rm(bundleDirectory, { recursive: true, force: true });
}
