import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appPath = "artifacts/the-147-kiosk";
const rootInputs = new Set([
  "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc",
  ".pnpmfile.cjs", ".easignore", ".gitignore", ".node-version", ".nvmrc",
  "tsconfig.json", "tsconfig.base.json",
]);

/** Include workspace dependency source, not merely the consuming app/manifests. */
export function releaseInputs(root, trackedFiles) {
  const files = [...new Set(trackedFiles)].sort();
  const manifests = files.filter(file =>
    /^(?:artifacts\/[^/]+|lib\/[^/]+|lib\/integrations\/[^/]+|scripts)\/package\.json$/.test(file));
  const packages = new Map();
  for (const file of manifests) {
    const manifest = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    if (packages.has(manifest.name)) throw new Error(`Duplicate workspace package: ${manifest.name}`);
    packages.set(manifest.name, { dir: path.posix.dirname(file), manifest });
  }
  const dirs = new Set();
  function visit(name) {
    const pkg = packages.get(name);
    if (!pkg) throw new Error(`Missing workspace source: ${name}`);
    if (dirs.has(pkg.dir)) return;
    dirs.add(pkg.dir);
    for (const [dep, version] of Object.entries({
      ...pkg.manifest.dependencies, ...pkg.manifest.devDependencies,
      ...pkg.manifest.optionalDependencies, ...pkg.manifest.peerDependencies,
    })) {
      if (String(version).startsWith("workspace:")) visit(dep);
    }
  }
  visit("@workspace/the-147-kiosk");
  if (!dirs.has(appPath)) throw new Error("Kiosk workspace path changed; review release input selection");
  const selected = files.filter(file => rootInputs.has(file) || manifests.includes(file) ||
    file.startsWith("patches/") || file.startsWith("scripts/") || file.startsWith(".eas/workflows/") ||
    [...dirs].some(dir => file.startsWith(`${dir}/`)));
  return {
    workspaceDirectories: [...dirs].sort(),
    files: selected.map(file => {
      const bytes = readFileSync(path.join(root, file));
      // GitHub tree hashes are Git blob hashes, not plain file hashes.
      const sha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
      return { path: file, sha };
    }),
  };
}

export function compareReleaseInputs(inputs, remote) {
  if (remote.truncated || !Array.isArray(remote.tree)) throw new Error("Remote Git tree is incomplete");
  const blobs = new Map();
  for (const entry of remote.tree) {
    if (entry.type !== "blob") continue;
    if (typeof entry.path !== "string" || !/^[a-f0-9]{40}$/.test(entry.sha) || blobs.has(entry.path)) {
      throw new Error("Remote Git tree contains invalid or duplicate blob entries");
    }
    blobs.set(entry.path, entry.sha);
  }
  return inputs.files.flatMap(file => {
    const sha = blobs.get(file.path);
    return sha === file.sha ? [] : [{ path: file.path, problem: sha ? "different" : "missing" }];
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try {
    const root = path.resolve(import.meta.dirname, "../../..");
    const files = execFileSync("git", [
      "ls-files", "--cached", "--others", "--exclude-standard", "-z",
    ], { cwd: root, maxBuffer: 8 * 1024 * 1024 }).toString("utf8").split("\0").filter(Boolean);
    const inputs = releaseInputs(root, files);
    if (process.argv[2]) {
      const remote = JSON.parse(readFileSync(process.argv[2], "utf8"));
      const differences = compareReleaseInputs(inputs, remote);
      if (differences.length) {
        throw new Error(`Release source mismatch:\n${differences.map(d => `${d.problem}: ${d.path}`).join("\n")}`);
      }
      console.log(`Verified ${inputs.files.length} release inputs, including ${inputs.workspaceDirectories.join(", ")}`);
    } else {
      console.log(JSON.stringify(inputs, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
