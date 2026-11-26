// Disposable PostgreSQL: never inherits the application's database URL or provider credentials.
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { build } from "esbuild";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import pg from "pg";

const directory = await mkdtemp(path.join(tmpdir(), "customer-qr-pg-"));
const bundleDirectory = await mkdtemp(path.join(process.cwd(), ".qr-db-test-"));
const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "LD_LIBRARY_PATH"]
  .filter(key => process.env[key]).map(key => [key, process.env[key]]));
let started = false;
const run = (command, args) => {
  const result = spawnSync(command, args, { env, encoding: "utf8", timeout: 60000 });
  assert.equal(result.status, 0, `${command} failed: ${result.stderr}`);
};
try {
  run("initdb", ["-D", path.join(directory, "data"), "-U", "qr_test", "--auth=trust", "--no-locale"]);
  run("pg_ctl", ["-D", path.join(directory, "data"), "-l", path.join(directory, "server.log"),
    "-o", `-k ${directory} -c listen_addresses=''`, "-w", "start"]);
  started = true;
  const pool = new pg.Pool({ host: directory, user: "qr_test", database: "postgres", max: 8 });
  try {
    await pool.query("CREATE TABLE customers (id INTEGER PRIMARY KEY); INSERT INTO customers VALUES (1), (2), (3)");
    // Generate the real Drizzle schema without reading the app DB or running production DDL.
    const exported = spawnSync("pnpm", ["--filter", "@workspace/db", "exec",
      "drizzle-kit", "export", "--config", "./drizzle.config.ts"], {
      env: { ...env, DATABASE_URL: `postgresql://qr_test@localhost/postgres?host=${encodeURIComponent(directory)}` },
      encoding: "utf8", timeout: 60000,
    });
    assert.equal(exported.status, 0, `Schema export failed: ${exported.stderr}`);
    const table = exported.stdout.match(/CREATE TABLE "customer_till_references"[\s\S]*?;/)?.[0];
    const foreignKey = exported.stdout.match(/ALTER TABLE "customer_till_references"[^;]*;/)?.[0];
    assert.ok(table, "QR reservation table must be in the declared schema");
    assert.ok(foreignKey, "QR reservation ownership must reference the customer table");
    await pool.query(table);
    await pool.query(foreignKey);
    const operations = exported.stdout.match(/CREATE TABLE "customer_till_operations"[\s\S]*?;/)?.[0];
    const operationsFk = exported.stdout.match(/ALTER TABLE "customer_till_operations"[^;]*;/)?.[0];
    assert.ok(operations); assert.ok(operationsFk);
    await pool.query(operations); await pool.query(operationsFk);
    const identityTable = exported.stdout.match(/CREATE TABLE "customer_square_identities"[\s\S]*?;/)?.[0];
    const identityFk = exported.stdout.match(/ALTER TABLE "customer_square_identities"[^;]*;/)?.[0];
    assert.ok(identityTable); assert.ok(identityFk);
    await pool.query(identityTable); await pool.query(identityFk);
    const reserve = (id, reference, squareId = null) => pool.query(
      `INSERT INTO customer_till_operations (customer_id,reference,square_customer_id,email_hash,idempotency_key)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *`,
      [id, reference, squareId, "fixture-hash", `fixture-key-${id}`]);
    const intents = await Promise.all(Array.from({ length: 8 }, (_, i) => reserve(1, `intent-${i}`)));
    assert.equal(intents.reduce((n, r) => n + r.rowCount, 0), 1, "One durable creation intent across devices");
    const intent = (await pool.query("SELECT * FROM customer_till_operations WHERE customer_id=1")).rows[0];
    assert.equal((await reserve(2, intent.reference)).rowCount, 0, "References cannot be reserved twice");
    const claims = await Promise.all(Array.from({ length: 8 }, () => pool.query(
      "UPDATE customer_till_operations SET phase='create_sent' WHERE customer_id=1 AND phase='reserved' RETURNING *")));
    assert.equal(claims.reduce((n, r) => n + r.rowCount, 0), 1, "Only one request can send a provider mutation");
    assert.equal((await pool.query("SELECT phase FROM customer_till_operations WHERE customer_id=1")).rows[0].phase,
      "create_sent", "Uncertain outcomes remain reserved across retries");
    await pool.query("UPDATE customer_till_operations SET square_customer_id='canonical-square' WHERE customer_id=1");
    assert.equal((await reserve(2, "intent-two", "canonical-square")).rowCount, 0);
    const insert = (id, square, reference) => pool.query(
      "INSERT INTO customer_till_references (customer_id,square_customer_id,reference) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING *",
      [id, square, reference]);
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => insert(1, "square-one", `reference-${i}`)));
    assert.equal(results.reduce((count, result) => count + result.rowCount, 0), 1);
    const saved = (await pool.query("SELECT * FROM customer_till_references WHERE customer_id=1")).rows[0];
    assert.ok(saved.reference);
    assert.equal((await insert(2, "square-one", "different-reference")).rowCount, 0, "Square identity cannot be claimed twice");
    assert.equal((await insert(2, "square-two", saved.reference)).rowCount, 0, "Reference cannot be claimed twice");
    assert.equal((await insert(1, "square-three", "another-reference")).rowCount, 0, "Customer cannot receive a second reservation");
    await assert.rejects(insert(999, "no-account", "unowned-reference"), error => error.code === "23503");
    assert.equal((await insert(2, "square-two", "reference-for-two")).rowCount, 1);
    await pool.query("DELETE FROM customers WHERE id=2");
    assert.equal((await pool.query("SELECT * FROM customer_till_references WHERE customer_id=2")).rowCount, 0);
    console.log("QR reservation PostgreSQL checks passed: actual declared schema, concurrent setup, unique ownership, foreign key and account deletion.");
    // Exercise the production repository and orchestration against an isolated database.
    await pool.query("DROP TABLE customer_square_identities, customer_till_operations, customer_till_references, customers CASCADE");
    const customerTable = exported.stdout.match(/CREATE TABLE "customers"[\s\S]*?;/)?.[0];
    assert.ok(customerTable);
    await pool.query(customerTable);
    await pool.query(table); await pool.query(foreignKey);
    await pool.query(operations); await pool.query(operationsFk);
    await pool.query(identityTable); await pool.query(identityFk);
    await pool.query("CREATE TABLE membership_subscriptions (id INTEGER PRIMARY KEY, customer_id INTEGER, square_customer_id TEXT)");
    const dependencies = Object.keys(JSON.parse(await readFile("package.json", "utf8")).dependencies)
      .filter(name => !name.startsWith("@workspace/"));
    const output = path.join(bundleDirectory, "integration.mjs");
    await build({ entryPoints: ["src/customer-till-store.integration.ts"], outfile: output,
      bundle: true, platform: "node", format: "esm", external: dependencies });
    const child = spawnSync(process.execPath, ["--test", output], {
      env: { ...env, NODE_ENV: "test", ENCRYPTION_KEY: "ab".repeat(32),
        DATABASE_URL: `postgresql://qr_test@localhost/postgres?host=${encodeURIComponent(directory)}` },
      stdio: "inherit", timeout: 90000,
    });
    assert.equal(child.status, 0, "Production QR repository integration checks");
  } finally { await pool.end(); }
} finally {
  if (started) run("pg_ctl", ["-D", path.join(directory, "data"), "-m", "immediate", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
  await rm(bundleDirectory, { recursive: true, force: true });
}
