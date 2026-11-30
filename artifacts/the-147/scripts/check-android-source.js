#!/usr/bin/env node

const { execFileSync } = require("node:child_process");

const mainRef = "refs/heads/main";

function runGit(args, repoRoot, execFile = execFileSync) {
  return execFile("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function checkAndroidSource({
  repoRoot,
  env = process.env,
  execFile = execFileSync,
  log = console.log,
  easProductionOnly = false,
} = {}) {
  if (
    easProductionOnly &&
    (env.EAS_BUILD_PLATFORM?.toLowerCase() !== "android" ||
      env.EAS_BUILD_PROFILE !== "production")
  ) {
    return { skipped: true };
  }

  if (!repoRoot) {
    throw new Error("The repository root is required to check Android source freshness.");
  }

  let selectedCommit;
  let branch;
  let mainCommit;
  try {
    selectedCommit = runGit(["rev-parse", "HEAD"], repoRoot, execFile);
    branch = runGit(["branch", "--show-current"], repoRoot, execFile) || "detached HEAD";
    runGit(["fetch", "--no-tags", "origin", mainRef], repoRoot, execFile);
    mainCommit = runGit(["rev-parse", "FETCH_HEAD"], repoRoot, execFile);
  } catch {
    throw new Error(
      "Could not verify Android source against current GitHub main. Confirm this checkout has an accessible origin remote and retry the pre-build check.",
    );
  }

  try {
    runGit(
      ["merge-base", "--is-ancestor", mainCommit, selectedCommit],
      repoRoot,
      execFile,
    );
  } catch (error) {
    if (error.status !== 1) {
      throw new Error(
        "Could not compare the selected Android source with current main. Fetch complete Git history and retry the pre-build check.",
      );
    }

    try {
      runGit(["merge-base", mainCommit, selectedCommit], repoRoot, execFile);
    } catch {
      throw new Error(
        "Could not establish shared Git history between the selected Android source and current main. Fetch complete Git history and retry the pre-build check.",
      );
    }

    throw new Error(
      [
        `Selected Android source "${branch}" (${selectedCommit.slice(0, 12)}) does not include current origin/main (${mainCommit.slice(0, 12)}).`,
        "Update the selected branch with a normal merge, then push it; do not rebase or force-push:",
        "  git fetch origin main && git merge --no-edit FETCH_HEAD && git push origin HEAD",
        "Then rerun: pnpm --filter @workspace/the-147 run prebuild:check",
      ].join("\n"),
    );
  }

  log(
    `Android source is current with origin/main (${mainCommit.slice(0, 12)}); selected ${branch} at ${selectedCommit.slice(0, 12)}.`,
  );
  return { selectedCommit, mainCommit, branch, skipped: false };
}

module.exports = { checkAndroidSource };

if (require.main === module) {
  const path = require("node:path");
  const appDir = path.resolve(__dirname, "..");
  const repoRoot = runGit(["rev-parse", "--show-toplevel"], appDir);
  try {
    const result = checkAndroidSource({
      repoRoot,
      easProductionOnly: process.argv.includes("--eas-production"),
    });
    if (result.skipped) {
      console.log("Android source freshness check skipped outside an Android production build.");
    }
  } catch (error) {
    console.error(`Android source check failed:\n${error.message}`);
    process.exitCode = 1;
  }
}
