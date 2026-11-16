import assert from "node:assert/strict";
import test from "node:test";
import { scryptSync } from "node:crypto";
import { createServer } from "node:http";
import { hashPin, hashPassword, verifyPin, verifyPassword } from "./encryption";
import { createLimiter } from "./concurrency";

test("asynchronous credentials remain compatible with stored scrypt hashes", async () => {
  for (const credential of ["123456", "Long-existing-password-2026"]) {
    const salt = "b7b356343b700d03ca3e198d35921076";
    const oldHash = scryptSync(credential, salt, 64).toString("hex");
    assert.equal((await hashPin(credential, salt)).hash, oldHash);
    assert.equal((await hashPassword(credential, salt)).hash, oldHash);
    assert.equal(await verifyPin(credential, oldHash, salt), true);
    assert.equal(await verifyPassword(credential, oldHash, salt), true);
    assert.equal(await verifyPassword("incorrect", oldHash, salt), false);
    assert.equal(await verifyPin(credential, "short", salt), false);
  }
  const first = await hashPassword("same");
  const second = await hashPassword("same");
  assert.notEqual(first.salt, second.salt);
  assert.equal(first.hash.length, 128);
});

test("unrelated HTTP requests complete while concurrent credentials are still deriving", async () => {
  const server = createServer((_req, res) => res.end("responsive"));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  let finished = 0;
  const hashes = Promise.all(Array.from({ length: 12 }, (_, i) =>
    hashPassword(`concurrent-${i}`).then(() => finished++)));
  try {
    const address = server.address() as { port: number };
    assert.equal(await (await fetch(`http://127.0.0.1:${address.port}`)).text(), "responsive");
    assert.ok(finished < 12, "HTTP must not wait for all queued hashes");
    await hashes;
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("bounded authentication queue transfers slots FIFO and recovers after errors", async () => {
  const limit = createLimiter(2, 1);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let active = 0;
  let peak = 0;
  const work = () => limit(async () => {
    active++; peak = Math.max(active, peak);
    await gate;
    active--;
  });
  const jobs = [work(), work(), work()];
  await assert.rejects(work(), /busy/);
  release();
  await Promise.all(jobs);
  assert.equal(peak, 2);
  await assert.rejects(limit(async () => { throw new Error("failure"); }), /failure/);
  assert.equal(await limit(async () => "recovered"), "recovered");
});
