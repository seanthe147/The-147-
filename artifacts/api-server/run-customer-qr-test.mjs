import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";

const directory = await mkdtemp(path.join(process.cwd(), ".qr-test-"));
try {
  const files = [];
  for (const name of ["customer-till-code-core", "customer-till-eligibility", "customer-till-groups", "customer-till-public", "customer-till-review-core"]) {
    const output = path.join(directory, `${name}.mjs`);
    await build({
      entryPoints: [`src/${name}.test.ts`], outfile: output, bundle: true,
      platform: "node", format: "esm", external: ["qrcode", "jsqr"],
    });
    files.push(output);
  }
  process.exitCode = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" }).status ?? 1;
} finally { await rm(directory, { recursive: true, force: true }); }
