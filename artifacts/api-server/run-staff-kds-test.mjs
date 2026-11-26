import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

// Match the existing staff-fixture browser runner's Nix support, without
// requiring Nix on ordinary CI hosts. Missing Chromium fails rather than skips.
const libraries = [
  ...(process.env.NIX_LDFLAGS?.match(/(?:^|\s)-L(\S+)/g) ?? []).map(flag => flag.trim().slice(2)),
  ...(existsSync("/nix/store") ? readdirSync("/nix/store")
    .filter(name => /-(?:mesa|mesa-libgbm|alsa-lib)-/.test(name))
    .map(name => path.join("/nix/store", name, "lib")) : []),
  process.env.LD_LIBRARY_PATH,
].filter(Boolean).join(":");
const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "src/staff-kds-dashboard.test.ts"], {
  stdio: "inherit",
  env: { ...process.env, ...(libraries ? { LD_LIBRARY_PATH: libraries } : {}) },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
