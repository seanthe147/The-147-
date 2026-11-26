import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { customerTillCode, parseTillPilot, type SquareTillCustomer, type TillDependencies } from "./customer-till-code-core.ts";

const pilot = { customerId: 13, squareCustomerId: "CANONICAL1234", reference: "147-test-reference-12345" };
const customer = { id: 13, email: "pilot@example.test", emailVerified: true, squareCustomerId: "OLDID12345" };
function fixture() {
  let record: SquareTillCustomer = { id: pilot.squareCustomerId, email_address: customer.email, version: 1 };
  let writes = 0;
  const square: TillDependencies = {
    getCustomer: async () => ({ ...record }),
    searchReference: async () => record.reference_id ? [{ ...record }] : [],
    setReference: async (_id, reference, version) => {
      if (version !== record.version) throw new Error("version mismatch");
      writes++;
      record = { ...record, reference_id: reference, version: version + 1 };
    },
  };
  return { square, get writes() { return writes; } };
}
test("disabled pilot and another account cannot read or provision", async () => {
  const f = fixture();
  assert.deepEqual(await customerTillCode(null, customer, false, f.square), { eligible: false, reference: null });
  assert.deepEqual(await customerTillCode(pilot, { ...customer, id: 99 }, false, f.square), { eligible: false, reference: null });
  await assert.rejects(customerTillCode(pilot, { ...customer, id: 99 }, true, f.square), /not enabled/);
  assert.equal(f.writes, 0);
});
test("GET does not provision; repeated and concurrent writes reuse one reference", async () => {
  const f = fixture();
  assert.deepEqual(await customerTillCode(pilot, customer, false, f.square), { eligible: true, reference: null });
  assert.equal(f.writes, 0);
  const responses = await Promise.all(Array.from({ length: 6 }, () => customerTillCode(pilot, customer, true, f.square)));
  assert.ok(responses.every(r => r.reference === pilot.reference));
  assert.equal(f.writes, 1);
  assert.equal((await customerTillCode(pilot, customer, true, f.square)).reference, pilot.reference);
  assert.equal(f.writes, 1);
});
test("merged alias is accepted only with canonical identity and matching verified email", async () => {
  const f = fixture();
  for (const changed of [{ email: "other@example.test" }, { emailVerified: false }, { squareCustomerId: null }]) {
    await assert.rejects(customerTillCode(pilot, { ...customer, ...changed }, true, f.square));
  }
  f.square.getCustomer = async () => ({ id: "OTHER", email_address: customer.email });
  await assert.rejects(customerTillCode(pilot, customer, true, f.square), /link needs/);
  assert.equal(f.writes, 0);
});
test("preserves unrelated references and blocks collisions", async () => {
  const f = fixture();
  const get = f.square.getCustomer;
  f.square.getCustomer = async id => ({ ...await get(id), reference_id: "wix-existing-id" });
  await assert.rejects(customerTillCode(pilot, customer, true, f.square), /not been changed/);
  f.square.getCustomer = get;
  f.square.searchReference = async () => [{ id: "OTHER" }];
  await assert.rejects(customerTillCode(pilot, customer, true, f.square), /already in use/);
  assert.equal(f.writes, 0);
});
test("ambiguous committed update is recovered read-only", async () => {
  const f = fixture();
  const write = f.square.setReference;
  f.square.setReference = async (...args) => { await write(...args); throw new Error("timeout"); };
  assert.equal((await customerTillCode(pilot, customer, true, f.square)).reference, pilot.reference);
  assert.equal(f.writes, 1);
});
test("uncommitted timeout and provider outage do not fabricate a reference", async () => {
  const f = fixture();
  f.square.setReference = async () => { throw new Error("timeout"); };
  await assert.rejects(customerTillCode(pilot, customer, true, f.square), /could not confirm/);
  f.square.getCustomer = async () => { throw new Error("offline"); };
  await assert.rejects(customerTillCode(pilot, customer, false, f.square), /offline/);
});
test("configuration is opt-in and rejects invalid references", () => {
  assert.equal(parseTillPilot(undefined), null);
  assert.deepEqual(parseTillPilot(JSON.stringify(pilot)), pilot);
  assert.throws(() => parseTillPilot(JSON.stringify({ ...pilot, reference: "an email@example.test" })));
});

test("QR engine used by the native renderer decodes to the raw reference only", () => {
  const require = createRequire(import.meta.url);
  const QRCode = require("qrcode");
  const jsQR = require("jsqr");
  const matrix = QRCode.create(pilot.reference, { errorCorrectionLevel: "M" }).modules;
  const scale = 8, quiet = 4, width = (matrix.size + quiet * 2) * scale;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < matrix.size; y++) for (let x = 0; x < matrix.size; x++) {
    if (!matrix.data[y * matrix.size + x]) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const offset = (((y + quiet) * scale + dy) * width + (x + quiet) * scale + dx) * 4;
      pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0;
    }
  }
  assert.equal(jsQR(pixels, width, width)?.data, pilot.reference);
});
