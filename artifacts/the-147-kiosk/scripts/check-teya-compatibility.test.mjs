import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, compareVersions, kotlinModuleVersion, versionValue } from "./check-teya-compatibility.mjs";

test("reads the requested version rather than a sibling or comment", () => {
  assert.equal(versionValue('# kotlin = "9"\nkotlin = "2.1.20"\nkotlin-android = "other"', "kotlin"), "2.1.20");
  assert.throws(() => versionValue('kotlin-android = "other"', "kotlin"));
});
test("parses the published Kotlin metadata header without inferring it from stdlib", () => {
  const header = Buffer.alloc(16);
  [3, 2, 4, 0].forEach((n, i) => header.writeUInt32BE(n, i * 4));
  assert.equal(kotlinModuleVersion(header), "2.4.0");
  assert.throws(() => kotlinModuleVersion(Buffer.alloc(2)));
});
test("reports all current kiosk baseline mismatches", () => {
  const result = assess({ compileSdk: "36", kotlin: "2.1.20", agp: "8.11.0" },
    { minCompileSdk: "37", kotlinMetadata: "2.4.0" });
  assert.equal(result.length, 3);
  assert.match(result.join("\n"), /compileSdk 36/);
  assert.match(result.join("\n"), /cannot read/);
});
test("does not claim a compiler block for Kotlin's one-minor metadata tolerance", () => {
  assert.deepEqual(assess({ compileSdk: "37", kotlin: "2.3.10", agp: "8.13.2" },
    { minCompileSdk: "37", kotlinMetadata: "2.4.0" }), []);
});
test("compares versions numerically", () => {
  assert.equal(compareVersions("8.9.0", "8.13.2"), -1);
  assert.equal(compareVersions("8.13.2", "8.13.2"), 0);
  assert.equal(compareVersions("8.14.3", "8.13"), 1);
  assert.throws(() => compareVersions("latest", "8.13"));
});
