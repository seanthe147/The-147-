import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";

const directory = await mkdtemp(path.join(process.cwd(), ".kiosk-customer-test-"));
try {
  const outfile = path.join(directory, "test.cjs");
  await build({
    entryPoints: ["src/kiosk-customer.test.mjs"], outfile, bundle: true,
    platform: "node", format: "cjs", packages: "external",
    alias: { "@workspace/api-zod": path.resolve("../../lib/api-zod/src/index.ts") },
    // The test reads neighbouring source contracts, not generated temporary files.
    define: { "import.meta.url": JSON.stringify(new URL("./src/kiosk-customer.test.mjs", import.meta.url).href) },
  });
  process.exitCode = spawnSync(process.execPath, ["--test", outfile], {
    stdio: "inherit",
    env: {
      ...process.env, NODE_ENV: "test", SQUARE_ENVIRONMENT: "sandbox",
      SQUARE_ACCESS_TOKEN: "kiosk-customer-test-fixture", SQUARE_LOC_ID: "kiosk-test-location",
    },
  }).status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
