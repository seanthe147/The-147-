// Disposable PostgreSQL: never inherits the application's database URL or provider credentials.
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import pg from "pg";

const directory = await mkdtemp(path.join(tmpdir(), "customer-qr-pg-"));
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
    const source = await readFile("src/storage.ts", "utf8");
    const migration = source.match(/CREATE TABLE IF NOT EXISTS customer_till_references \([\s\S]*?\);/)?.[0];
    assert.ok(migration);
    await pool.query(migration);
    await pool.query(migration); // Startup migration must be repeatable.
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
    console.log("QR reservation PostgreSQL checks passed: concurrent setup, unique ownership, foreign key, repeated migration and account deletion.");
  } finally { await pool.end(); }
} finally {
  if (started) run("pg_ctl", ["-D", path.join(directory, "data"), "-m", "immediate", "-w", "stop"]);
  await rm(directory, { recursive: true, force: true });
}
