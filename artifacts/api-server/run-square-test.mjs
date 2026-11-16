import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";

const directory = await mkdtemp(path.join(process.cwd(), ".square-test-"));
try {
  const output = path.join(directory, "test.cjs");
  await build({
    entryPoints: [process.argv[2]],
    outfile: output,
    bundle: true,
    platform: "node",
    format: "cjs",
    packages: "external",
  });
  process.exitCode = spawnSync(process.execPath, ["--test", output], {
    stdio: "inherit",
  }).status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
