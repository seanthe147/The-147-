const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { checkAndroidSource } = require("./check-android-source");

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function createRepository(t) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "android-source-check-"));
  const bareRepo = path.join(tempDir, "origin.git");
  const repoRoot = path.join(tempDir, "working");
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  git(["init", "--bare", "--initial-branch=main", bareRepo], tempDir);
  fs.mkdirSync(repoRoot);
  git(["init", "--initial-branch=main"], repoRoot);
  git(["config", "user.name", "Release Check Test"], repoRoot);
  git(["config", "user.email", "release-check@example.invalid"], repoRoot);
  fs.writeFileSync(path.join(repoRoot, "release.txt"), "initial\n");
  git(["add", "release.txt"], repoRoot);
  git(["commit", "-m", "initial main"], repoRoot);
  git(["remote", "add", "origin", bareRepo], repoRoot);
  git(["push", "-u", "origin", "main"], repoRoot);
  git(["switch", "-c", "android-release"], repoRoot);
  fs.writeFileSync(path.join(repoRoot, "release.txt"), "release change\n");
  git(["commit", "-am", "release change"], repoRoot);
  git(["switch", "main"], repoRoot);
  fs.writeFileSync(path.join(repoRoot, "main-only.txt"), "current main\n");
  git(["add", "main-only.txt"], repoRoot);
  git(["commit", "-m", "advance main"], repoRoot);
  git(["push", "origin", "main"], repoRoot);
  git(["switch", "android-release"], repoRoot);

  return { repoRoot };
}

test("blocks an Android release branch that does not include current main", (t) => {
  const { repoRoot } = createRepository(t);
  assert.throws(
    () => checkAndroidSource({ repoRoot, log: () => {} }),
    (error) => {
      assert.match(error.message, /does not include current origin\/main/);
      assert.match(error.message, /git fetch origin main && git merge --no-edit FETCH_HEAD && git push origin HEAD/);
      assert.match(error.message, /do not rebase or force-push/);
      return true;
    },
  );
});

test("passes after the release branch merges current main", (t) => {
  const { repoRoot } = createRepository(t);
  git(["fetch", "origin", "main"], repoRoot);
  git(["merge", "--no-edit", "FETCH_HEAD"], repoRoot);

  const result = checkAndroidSource({ repoRoot, log: () => {} });
  assert.equal(result.skipped, false);
  assert.equal(result.branch, "android-release");
  assert.ok(result.selectedCommit);
  assert.ok(result.mainCommit);
});

test("fails closed when current main cannot be fetched", (t) => {
  const { repoRoot } = createRepository(t);
  git(["remote", "remove", "origin"], repoRoot);
  assert.throws(
    () => checkAndroidSource({ repoRoot, log: () => {} }),
    /Could not verify Android source against current GitHub main/,
  );
});

test("the cloud fallback only runs for Android production builds", () => {
  assert.deepEqual(
    checkAndroidSource({
      repoRoot: "/unused",
      env: { EAS_BUILD_PLATFORM: "ios", EAS_BUILD_PROFILE: "production" },
      easProductionOnly: true,
    }),
    { skipped: true },
  );
  assert.deepEqual(
    checkAndroidSource({
      repoRoot: "/unused",
      env: { EAS_BUILD_PLATFORM: "android", EAS_BUILD_PROFILE: "preview" },
      easProductionOnly: true,
    }),
    { skipped: true },
  );
});
