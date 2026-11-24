import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";

const directory = await mkdtemp(path.join(process.cwd(), ".wallet-test-"));
try {
  const output = path.join(directory, "test.mjs");
  await build({
    entryPoints: ["src/wallet/pass-core.test.ts"],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "esm",
    external: ["express", "node-forge", "passkit-generator", "zod"],
  });
  process.exitCode = spawnSync(process.execPath, ["--test", output], { stdio: "inherit" }).status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
