const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const path = require("node:path");
const { test } = require("node:test");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");

const root = path.resolve(__dirname, "..");
const mobileRequire = createRequire(path.join(root, "artifacts/the-147/package.json"));
const cliRequire = createRequire(mobileRequire.resolve("@expo/cli/package.json"));
const forge = cliRequire("node-forge");
const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 65537 });

// All denial-of-service probes run in a separate, time-limited process.
function runProbe(source, timeout = 5000) {
  const result = spawnSync(process.execPath, ["-e", source], {
    timeout, encoding: "utf8", cwd: root,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

test("deepmerge blocks prototype poisoning in both distributed entrypoints", () => {
  const kioskRequire = createRequire(path.join(root, "artifacts/the-147-kiosk/package.json"));
  const kioskCliRequire = createRequire(kioskRequire.resolve("@expo/cli/package.json"));
  const configRequire = createRequire(kioskCliRequire.resolve("@expo/config/package.json"));
  const mergeRoot = path.dirname(configRequire.resolve("deepmerge/package.json"));
  for (const entry of ["dist/cjs.js", "dist/umd.js"]) {
    const merge = require(path.join(mergeRoot, entry));
    const malicious = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},"prototype":{"polluted":true},"safe":1}');
    for (const target of [{}, Object.create(null), malicious]) {
      for (const options of [{}, { clone: false }]) {
        const result = merge(target, malicious, options);
        assert.equal(Object.getPrototypeOf(result), Object.prototype);
        assert.equal(result.polluted, undefined);
        for (const key of ["__proto__", "constructor", "prototype"]) {
          assert.equal(Object.hasOwn(result, key), false, `${entry}: unsafe ${key}`);
        }
        assert.equal(result.safe, 1);
      }
    }
    const nested = merge({ settings: malicious }, { list: [malicious] });
    assert.equal(nested.settings.polluted, undefined);
    assert.equal(nested.list[0].polluted, undefined);
    assert.equal({}.polluted, undefined);
    const symbol = Symbol("config");
    const target = { plugins: ["a"], nested: { a: 1 }, [symbol]: { a: 1 } };
    const source = { plugins: ["b"], nested: { b: 2 }, [symbol]: { b: 2 } };
    assert.deepEqual(merge(target, source), {
      plugins: ["a", "b"], nested: { a: 1, b: 2 }, [symbol]: { a: 1, b: 2 },
    });
    assert.deepEqual(target.plugins, ["a"]);
    assert.deepEqual(merge.all([{ a: 1 }, { b: 2 }]), { a: 1, b: 2 });
    assert.deepEqual(merge({ plugins: ["a"] }, { plugins: ["b"] }, {
      arrayMerge: (_target, source) => source,
    }), { plugins: ["b"] });
  }
});

test("Zod rejects oversized constrained arrays before validating their elements", () => {
  runProbe(`
    const assert = require("node:assert/strict");
    const { z } = require("./artifacts/api-server/node_modules/zod");
    let calls = 0;
    const schema = z.array(z.any().superRefine(() => { calls++; })).max(10);
    const result = schema.safeParse(new Array(100000).fill("invalid"));
    assert.equal(result.success, false);
    assert.equal(calls, 0);
    assert.equal(result.error.issues.length, 1);
    assert.equal(schema.safeParse(["valid"]).success, true);
  `);
});

test("URI decoding and glob pattern preprocessing handle adversarial input promptly", () => {
  runProbe(`
    const assert = require("node:assert/strict");
    const { createRequire } = require("node:module");
    const cliRequire = createRequire(${JSON.stringify(mobileRequire.resolve("@expo/cli/package.json"))});
    const globRequire = createRequire(cliRequire.resolve("glob/package.json"));
    const { minimatch } = globRequire("minimatch");
    minimatch("file.txt", "**/../".repeat(40) + "*.txt", { optimizationLevel: 2 });
    assert.equal(minimatch("file.txt", "*.txt"), true);
    const navigationRequire = createRequire(${JSON.stringify(mobileRequire.resolve("@react-navigation/bottom-tabs/package.json"))});
    const nativeRequire = createRequire(navigationRequire.resolve("@react-navigation/native/package.json"));
    const coreRequire = createRequire(nativeRequire.resolve("@react-navigation/core/package.json"));
    const queryRequire = createRequire(coreRequire.resolve("query-string/package.json"));
    (async () => {
      const { default: decode } = await import(require("node:url").pathToFileURL(queryRequire.resolve("decode-uri-component")).href);
      let input = "";
      for (let i = 0; i < 32000; i++) {
        input += "%" + Math.floor(i / 256).toString(16).padStart(2, "0")
          + "%" + (i % 256).toString(16).padStart(2, "0") + "x";
      }
      decode(input + "%zz");
      assert.equal(decode("hello%20world"), "hello world");
    })().catch(e => { console.error(e); process.exit(1); });
  `);
});

test("aborted glob traversal performs no directory reads", () => {
  runProbe(`
    const assert = require("node:assert/strict");
    const { createRequire } = require("node:module");
    const cliRequire = createRequire(${JSON.stringify(mobileRequire.resolve("@expo/cli/package.json"))});
    const { glob } = cliRequire("glob");
    let reads = 0;
    const controller = new AbortController();
    controller.abort(new Error("probe-abort"));
    (async () => {
      await assert.rejects(glob("**/*", {
        signal: controller.signal,
        fs: { ...require("node:fs"), readdir() { reads++; throw Error("Unexpected read"); } },
      }), /probe-abort/);
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(reads, 0);
    })().catch(e => { console.error(e); process.exit(1); });
  `);
});

test("body-parser survives trailing bytes after a compressed request", () => {
  runProbe(`
    const assert = require("node:assert/strict");
    const http = require("node:http");
    const zlib = require("node:zlib");
    const express = require("./artifacts/api-server/node_modules/express");
    const app = express();
    app.use(express.json());
    app.post("/", (_req, res) => res.json({ ok: true }));
    app.use((err, _req, res, _next) => res.status(400).json({ error: err.type }));
    const server = app.listen(0, "127.0.0.1", async () => {
      try {
        const body = Buffer.concat([zlib.gzipSync('{"test":true}'), Buffer.from("trailing-garbage")]);
        const send = data => new Promise((resolve, reject) => {
          const req = http.request({
            host: "127.0.0.1", port: server.address().port, method: "POST",
            headers: { "content-type": "application/json", "content-encoding": "gzip", "content-length": data.length },
          }, res => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
          req.on("error", reject); req.end(data);
        });
        await send(body);
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(await send(zlib.gzipSync('{"test":true}')), 200);
      } catch(e) { console.error(e); process.exitCode = 1; }
      finally { server.close(); }
    });
  `);
});

test("node-forge rejects small-order Ed25519 keys and out-of-range OID arcs", () => {
  const identity = Buffer.alloc(32);
  identity[0] = 1;
  const signature = Buffer.alloc(64);
  identity.copy(signature);
  assert.equal(forge.ed25519.verify({
    message: "admin=true", encoding: "utf8", signature, publicKey: identity,
  }), false);
  assert.throws(() => forge.asn1.oidToDer("0.42.840.113549.1.1.1"));
});

function digestInfo(hash, parameters = true) {
  const { asn1 } = forge;
  const algorithm = [
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false,
      asn1.oidToDer(forge.oids.sha256).getBytes()),
  ];
  if (parameters) {
    algorithm.push(asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, ""));
  }
  return asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, algorithm),
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, hash),
  ]);
}

function signStructure(info) {
  return forge.pki.rsa.encrypt(forge.asn1.toDer(info).getBytes(), keys.privateKey, 0x01);
}

test("node-forge accepts valid SHA-256 signatures with and without NULL parameters", () => {
  const digest = forge.md.sha256.create().update("security regression").digest().getBytes();
  for (const parameters of [true, false]) {
    assert.equal(keys.publicKey.verify(digest, signStructure(digestInfo(digest, parameters))), true);
  }
  const md = forge.md.sha256.create().update("normal signing");
  const signature = keys.privateKey.sign(md);
  assert.equal(keys.publicKey.verify(md.digest().getBytes(), signature), true);
  assert.equal(keys.publicKey.verify(forge.md.sha256.create().update("tampered").digest().getBytes(),
    signature), false);
});

test("node-forge rejects extra nested DigestAlgorithm elements (CVE-2026-85393)", () => {
  const digest = forge.md.sha256.create().update("nested garbage").digest().getBytes();
  const info = digestInfo(digest);
  info.value[0].value.push(forge.asn1.create(
    forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OCTETSTRING, false, "garbage"));
  assert.throws(() => keys.publicKey.verify(digest, signStructure(info)), /DigestInfo/);
});

test("node-forge rejects nonempty NULL algorithm parameters", () => {
  const digest = forge.md.sha256.create().update("invalid NULL").digest().getBytes();
  const info = digestInfo(digest);
  info.value[0].value[1].value = "garbage";
  assert.throws(() => keys.publicKey.verify(digest, signStructure(info)), /DigestInfo/);
});

// Check every active Metro version in pnpm's installation lockfile, not stale
// package directories left behind by previous installs.
const lock = fs.readFileSync(path.join(root, "node_modules/.pnpm/lock.yaml"), "utf8");
const metroVersions = [...new Set([...lock.matchAll(/^  metro@(0\.\d+\.\d+)(?:\(|:)/gm)]
  .map((match) => match[1]))];
assert.ok(metroVersions.length > 0, "Expected at least one installed Metro version");

for (const version of metroVersions) {
  test(`Metro ${version} reads PNG/SVG assets with the patched image-size API`, async () => {
    const legacyMetro = version.startsWith("0.83.");
    const activePatch = lock.match(new RegExp(`  metro@${version.replaceAll(".", "\\.")}:\\n    hash: ([a-f0-9]+)`));
    if (legacyMetro) assert.ok(activePatch, `Expected patched Metro ${version}`);
    const packageDir = activePatch
      ? `metro@${version}_patch_hash=${activePatch[1]}`
      : `metro@${version}`;
    const metroDir = path.join(root, "node_modules/.pnpm", packageDir, "node_modules/metro");
    const metroRequire = createRequire(path.join(metroDir, "package.json"));
    if (legacyMetro) {
      const imagePackage = path.resolve(metroDir, "../image-size/package.json");
      assert.equal(JSON.parse(fs.readFileSync(imagePackage, "utf8")).version, "2.0.4");
    }
    const { getAssetSize, getAssetData } = metroRequire("./src/Assets.js");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64");
    assert.deepEqual(getAssetSize("png", png, "pixel.png"), { width: 1, height: 1 });
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16"/>');
    assert.deepEqual(getAssetSize("svg", svg, "icon.svg"), { width: 32, height: 16 });
    assert.throws(() => getAssetSize("png", Buffer.alloc(0), "empty.png"), /empty/);
    const assetDir = fs.mkdtempSync(path.join(os.tmpdir(), "metro-security-"));
    try {
      const assetPath = path.join(assetDir, "pixel.png");
      fs.writeFileSync(assetPath, png);
      const assetData = await getAssetData(assetPath, "", [], "web", "/assets");
      assert.equal(assetData.width, 1);
      assert.equal(assetData.height, 1);
      assert.deepEqual(assetData.files, [assetPath]);
    } finally {
      fs.rmSync(assetDir, { recursive: true, force: true });
    }

    if (!legacyMetro) return; // Modern Metro has its own image reader.

    // Run malformed inputs in a child process so a parser regression fails
    // with a timeout instead of hanging the test runner forever.
    const result = spawnSync(process.execPath, ["-e", `
      const { imageSize } = require(${JSON.stringify(metroRequire.resolve("image-size"))});
      const icns = Buffer.alloc(16);
      icns.write("icns"); icns.writeUInt32BE(16, 4); icns.write("ic07", 8);
      const heif = Buffer.alloc(32);
      heif.writeUInt32BE(24, 0); heif.write("ftyp", 4); heif.write("heic", 8);
      heif.write("heic", 16); heif.write("mif1", 20); heif.write("meta", 28);
      const jxl = Buffer.from([0,0,0,12,74,88,76,32,13,10,135,10,0,0,0,0,106,120,108,99]);
      for (const input of [icns, heif, jxl]) {
        try { imageSize(input); } catch (error) {
          if (!(error instanceof Error)) throw error;
        }
      }
    `], { timeout: 5000, encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });
}

test("nodemailer composes an email without external credentials or network access", async () => {
  const apiRequire = createRequire(path.join(root, "artifacts/api-server/package.json"));
  const transport = apiRequire("nodemailer").createTransport({ streamTransport: true, buffer: true });
  const result = await transport.sendMail({
    from: "sender@example.com", to: "recipient@example.com",
    subject: "Security upgrade smoke test", text: "Test message",
  });
  assert.match(result.message.toString(), /Subject: Security upgrade smoke test/);
  assert.match(result.message.toString(), /Test message/);
});
