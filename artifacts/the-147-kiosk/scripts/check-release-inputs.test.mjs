import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { releaseInputs, compareReleaseInputs } from "./check-release-inputs.mjs";

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "kiosk-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = {
    "artifacts/the-147-kiosk/package.json": JSON.stringify({
      name: "@workspace/the-147-kiosk",
      devDependencies: { "@workspace/api-client-react": "workspace:*" },
    }),
    "artifacts/the-147-kiosk/app/index.tsx": "useGetVenueOpeningHours();",
    "lib/api-client-react/package.json": JSON.stringify({
      name: "@workspace/api-client-react", dependencies: { "@workspace/contracts": "workspace:*" },
    }),
    "lib/api-client-react/src/generated/api.ts": "export function useGetVenueOpeningHours() {}",
    "lib/contracts/package.json": '{"name":"@workspace/contracts"}',
    "lib/contracts/src/index.ts": 'export const label = "£1 🎱";',
    "artifacts/customer/package.json": '{"name":"@workspace/customer"}',
    "artifacts/customer/app/index.tsx": "unrelated app source",
    "package.json": '{"private":true}',
    "pnpm-lock.yaml": "lockfileVersion: '9.0'",
    "patches/example.patch": "native patch",
    ".eas/workflows/sunmi-trial-startup-fix.yml": "jobs: {}",
    "attached_assets/private.txt": "must not be included",
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return releaseInputs(root, Object.keys(files));
}

test("release verification covers transitive shared source, patches and install manifests", t => {
  const inputs = fixture(t);
  const paths = inputs.files.map(file => file.path);
  assert(paths.includes("lib/api-client-react/src/generated/api.ts"));
  assert(paths.includes("lib/contracts/src/index.ts"));
  assert(paths.includes("artifacts/customer/package.json"));
  assert(paths.includes("patches/example.patch"));
  assert(paths.includes(".eas/workflows/sunmi-trial-startup-fix.yml"));
  assert(!paths.includes("artifacts/customer/app/index.tsx"));
  assert(!paths.includes("attached_assets/private.txt"));
});

test("an app-only source sync rejects the stale generated library that caused startup failure", t => {
  const inputs = fixture(t);
  const tree = inputs.files.map(file => ({ ...file, type: "blob" }));
  const api = tree.find(file => file.path.endsWith("generated/api.ts"));
  api.sha = "0".repeat(40);
  assert.deepEqual(compareReleaseInputs(inputs, { tree }), [{
    path: api.path, problem: "different",
  }]);
  assert.deepEqual(compareReleaseInputs(inputs, {
    tree: inputs.files.map(file => ({ ...file, type: "blob" })),
  }), []);
});

test("missing files and incomplete remote trees cannot pass verification", t => {
  const inputs = fixture(t);
  assert.equal(compareReleaseInputs(inputs, { tree: [] }).length, inputs.files.length);
  assert.throws(() => compareReleaseInputs(inputs, { tree: [], truncated: true }), /incomplete/);
  assert.throws(() => compareReleaseInputs(inputs, {
    tree: [{ type: "blob", path: "file", sha: "not-a-hash" }],
  }), /invalid/);
});
