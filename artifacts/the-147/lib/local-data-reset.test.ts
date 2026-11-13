import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_STORAGE_KEYS, APP_SECURE_KEYS, clearLocalAppData, LOCAL_RESET_MESSAGE } from "./local-data-reset.ts";
import { createAnalyticsIdentity } from "./analytics-identity.ts";
import { createLocalFiles } from "./local-files-core.ts";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("reset signs out, clears owned caches and credentials without deleting unrelated data", async () => {
  const storage = new Map([...APP_STORAGE_KEYS, "other-app"].map(key => [key, "stored"]));
  const secure = new Set(APP_SECURE_KEYS);
  let signedIn = true, cache = true, images = true, analytics = true;
  await clearLocalAppData({
    signOut: async () => { signedIn = false; },
    clearMemory: async () => { cache = false; },
    clearAnalytics: async () => { analytics = false; },
    removeStorage: async keys => { for (const key of keys) storage.delete(key); },
    removeSecure: async key => { secure.delete(key); },
    clearImages: async () => { images = false; },
    clearFiles: async () => {},
  });
  assert.deepEqual([signedIn, cache, images, analytics], [false, false, false, false]);
  assert.deepEqual([...storage.keys()], ["other-app"]);
  assert.equal(secure.size, 0);
  assert.match(LOCAL_RESET_MESSAGE, /NOT deleted or cancelled/);
  assert.match(LOCAL_RESET_MESSAGE, /does not opt out/);
});

test("partial failures are reported but remaining storage layers are still attempted", async () => {
  let removed = false, images = false;
  await assert.rejects(clearLocalAppData({
    signOut: async () => { throw new Error("storage failed"); },
    clearMemory: async () => {},
    clearAnalytics: async () => {},
    removeStorage: async () => { removed = true; },
    removeSecure: async () => { throw new Error("locked keychain"); },
    clearImages: async () => { images = true; },
    clearFiles: async () => {},
  }), /Some local data could not be cleared/);
  assert.equal(removed && images, true);
});

test("clearing analytics removes persisted and memoized identities; next use gets a new ID", async () => {
  let stored: string | null = "old-id", count = 0;
  const identity = createAnalyticsIdentity({
    getItem: async () => stored,
    setItem: async (_, id) => { stored = id; },
    removeItem: async () => { stored = null; },
  }, () => `new-${++count}`);
  assert.equal(await identity.get(), "old-id");
  await identity.clear();
  assert.equal(stored, null);
  assert.equal(await identity.get(), "new-1");
  assert.equal(await identity.get(), "new-1");
});

test("a pending analytics write cannot restore the old identity after clearing", async () => {
  let stored: string | null = null;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const identity = createAnalyticsIdentity({
    getItem: async () => null,
    setItem: async (_, id) => { await waiting; stored = id; },
    removeItem: async () => { stored = null; },
  }, () => "generated");
  const pending = identity.get();
  const clearing = identity.clear();
  assert.equal(await identity.get(), null);
  release();
  await clearing;
  assert.equal(await pending, null);
  assert.equal(stored, null);
});

test("analytics storage deletion errors propagate and are retryable", async () => {
  let failed = true;
  const identity = createAnalyticsIdentity({
    getItem: async () => "old",
    setItem: async () => {},
    removeItem: async () => { if (failed) throw new Error("storage unavailable"); },
  }, () => "new");
  await identity.get();
  await assert.rejects(identity.clear(), /storage unavailable/);
  failed = false;
  await identity.clear();
});

test("tracked downloads and picker copies are removed without deleting original files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "local-reset-files-"));
  const owned = path.join(root, "app");
  await fs.mkdir(owned);
  const original = path.join(root, "original.pdf");
  const copy = path.join(owned, "picked.pdf");
  const download = path.join(owned, "download.pdf");
  await Promise.all([original, copy, download].map(file => fs.writeFile(file, "sensitive fixture")));
  let index: string | null = null;
  const files = createLocalFiles({
    readIndex: async () => index,
    writeIndex: async value => { index = value; },
    removeIndex: async () => { index = null; },
    isOwned: file => file.startsWith(`${owned}/`),
    deleteFile: file => fs.rm(file, { force: true }),
    clearOwnedDirectories: async () => {},
  });
  try {
    await Promise.all([files.track(copy), files.track(download)]);
    assert.equal(JSON.parse(index!).length, 2);
    await files.clear();
    assert.equal(index, null);
    await assert.rejects(fs.stat(copy), /ENOENT/);
    await assert.rejects(fs.stat(download), /ENOENT/);
    assert.equal(await fs.readFile(original, "utf8"), "sensitive fixture");
    await assert.rejects(files.track(original), /outside app-owned/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test("file deletion failure retains its index for retry and fails the full reset", async () => {
  let index: string | null = '["app/sensitive.pdf"]', fail = true;
  const files = createLocalFiles({
    readIndex: async () => index,
    writeIndex: async value => { index = value; },
    removeIndex: async () => { index = null; },
    isOwned: file => file.startsWith("app/"),
    deleteFile: async () => { if (fail) throw new Error("File deletion failed"); },
    clearOwnedDirectories: async () => {},
  });
  await assert.rejects(clearLocalAppData({
    signOut: async () => {}, clearMemory: async () => {}, clearAnalytics: async () => {},
    removeStorage: async () => {}, removeSecure: async () => {}, clearImages: async () => {},
    clearFiles: () => files.clear(),
  }), /File deletion failed/);
  assert.equal(index, '["app/sensitive.pdf"]');
  fail = false;
  await files.clear();
  assert.equal(index, null);
});

test("unknown or corrupt file indexes cannot delete unrelated files", async () => {
  let index = '["outside/original.pdf"]', deletes = 0;
  const files = createLocalFiles({
    readIndex: async () => index,
    writeIndex: async value => { index = value; },
    removeIndex: async () => {},
    isOwned: file => file.startsWith("app/"),
    deleteFile: async () => { deletes++; },
    clearOwnedDirectories: async () => {},
  });
  await assert.rejects(files.clear(), /Unsafe local file path/);
  index = '{"bad":true}';
  await assert.rejects(files.clear(), /damaged/);
  assert.equal(deletes, 0);
});
