import test from "node:test";
import assert from "node:assert/strict";
import { parseKioskFulfilment } from "./kiosk-fulfilment.ts";

test("collection requires no table and cannot inherit a stale table note", () => {
  for (const table of [undefined, "", "12", null, "<script>"]) {
    assert.deepEqual(parseKioskFulfilment("collect", table), { ok: true, fulfilment: "collect", tableNote: "COLLECT" });
  }
});
test("legacy requests remain table service and require a valid table", () => {
  for (const mode of [undefined, "table"]) {
    assert.deepEqual(parseKioskFulfilment(mode, " 12 "), { ok: true, fulfilment: "table", tableNote: "Table 12" });
    for (const table of ["", "0", "-1", "1.5", "1000", undefined, 12]) {
      assert.equal(parseKioskFulfilment(mode, table).ok, false);
    }
  }
  assert.equal(parseKioskFulfilment("delivery", "12").ok, false);
});
