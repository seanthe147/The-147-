import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { readFileSync } from "node:fs";

const directory = await mkdtemp(path.join(process.cwd(), ".wallet-test-"));
try {
  const external = Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies)
    .filter(name => !name.startsWith("@workspace/"));
  const outputs = [];
  const available = ["pass-core", "pass-details", "update-protocol", "update-service", "google-wallet-core", "google-wallet-api", "google-wallet-handlers"];
  const suites = process.argv.length > 2 ? process.argv.slice(2) : available;
  if (suites.some(name => !available.includes(name))) throw new Error("Unknown Wallet test suite");
  for (const name of suites) {
    const output = path.join(directory, `${name}.mjs`);
    await build({ entryPoints: [`src/wallet/${name}.test.ts`], outfile: output, bundle: true,
      platform: "node", format: "esm", external });
    outputs.push(output);
  }
  // Fixture-only keys/URL. Unit tests inject repositories and notifications; no app DB or Apple calls.
  const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LD_LIBRARY_PATH"].filter(key => process.env[key])
    .map(key => [key, process.env[key]]));
  Object.assign(env, { NODE_ENV: "test", ENCRYPTION_KEY: "ab".repeat(32),
    DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:1/unused" });
  process.exitCode = spawnSync(process.execPath, ["--test", ...outputs], { stdio: "inherit", env }).status ?? 1;
} finally {
  await rm(directory, { recursive: true, force: true });
}
