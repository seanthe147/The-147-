const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createRequire } = require("node:module");
const { once } = require("node:events");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { Readable } = require("node:stream");

const root = path.resolve(__dirname, "..");
const apiRequire = createRequire(path.join(root, "artifacts/api-server/package.json"));
const kioskRequire = createRequire(path.join(root, "artifacts/the-147-kiosk/package.json"));
const cliRequire = createRequire(kioskRequire.resolve("@expo/cli/package.json"));
const tar = cliRequire("tar");
const activeLock = fs.readFileSync(path.join(root, "node_modules/.pnpm/lock.yaml"), "utf8");
const fixed = {
  "cross-spawn": ["7.1.2"], ws: ["6.2.7", "7.5.14", "8.23.1"],
  tar: ["8.1.0"], joi: ["17.13.9"], terser: ["5.51.4"], "node-forge": ["1.4.4"],
};
function installed(name, version = fixed[name][0]) {
  return path.join(root, "node_modules/.pnpm", `${name}@${version}`, "node_modules", name);
}
function probe(source) {
  // Bound both execution time and heap use; never attack a running app/server.
  const result = spawnSync(process.execPath, ["--max-old-space-size=256", "-e", source], {
    cwd: root, encoding: "utf8", timeout: 8000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
}

test("every active copy of the six dependency families uses a fixed version", () => {
  for (const [name, versions] of Object.entries(fixed)) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`^  ${escaped}@(\\d+\\.\\d+\\.\\d+(?:-[\\w.-]+)?)(?:\\([^\\n]*)?:`, "gm");
    const actual = [...new Set([...activeLock.matchAll(pattern)].map(m => m[1]))].sort();
    assert.deepEqual(actual, [...versions].sort(), name);
    for (const version of versions) {
      assert.equal(require(path.join(installed(name, version), "package.json")).version, version);
    }
  }
  assert.match(activeLock, /'@expo\/cli@54\.0\.28':\n    hash:/);
});

test("cross-spawn preserves literal arguments without invoking a shell", () => {
  const spawn = require(installed("cross-spawn"));
  const args = ['" & echo fixture & "', "%FIXTURE%", 'backslash\\"quote', "space and ; | &"];
  const result = spawn.sync(process.execPath,
    ["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1)))", ...args],
    { encoding: "utf8" });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), args);
});

test("Windows batch escaping rejects command separators and neutralizes expansions", () => {
  // Exercise the actual Windows escaping implementation on Linux; this is
  // intentionally not described as an end-to-end Windows execution test.
  const escape = require(path.join(installed("cross-spawn"), "lib/util/escape.js"));
  for (const fn of [escape.command, escape.argument, escape.batchCommand, escape.batchArgument]) {
    for (const value of ["safe\ninjected", "safe\rinjected"]) assert.throws(() => fn(value), TypeError);
    assert.ok(fn("%FIXTURE%").includes("%%cd:~,%FIXTURE%%cd:~,%"));
  }
  assert.equal(escape.batchArgument('" & echo fixture & "'), '""" & echo fixture & """');
  assert.equal(escape.batchArgument('a\\"'), '"a\\\\"""');
  assert.equal(escape.batchCommand("tool with spaces.cmd"), '"tool with spaces.cmd"');
});

for (const version of fixed.ws) {
  test(`ws ${version} echoes, answers ping and bounds stalled automatic pongs`, { timeout: 10000 }, async () => {
    const WS = require(installed("ws", version));
    const server = new WS.Server({ host: "127.0.0.1", port: 0 });
    let client;
    let peer;
    server.on("connection", socket => {
      peer = socket;
      socket.on("error", () => {});
      socket.on("message", data => socket.send(data));
    });
    try {
      await once(server, "listening");
      client = new WS(`ws://127.0.0.1:${server.address().port}`);
      client.on("error", () => {});
      await once(client, "open");
      const echo = once(client, "message");
      client.send("security fixture");
      assert.equal((await echo)[0].toString(), "security fixture");
      const pong = once(client, "pong");
      client.ping("heartbeat");
      assert.equal((await pong)[0].toString(), "heartbeat");
      assert.ok(peer._maxPendingAutoPongs > 0, "a finite protection is enabled by default");

      // Simulate blocked writes, without allocating an unbounded ping flood.
      peer._maxPendingAutoPongs = 2;
      let queued = 0;
      peer.pong = () => { queued++; }; // Deliberately do not complete writes.
      for (let i = 0; i < 3; i++) peer._receiver.emit("ping", Buffer.from("stalled"));
      assert.equal(queued, 2);
      assert.notEqual(peer.readyState, WS.OPEN, "excess pings terminate the stalled peer");
    } finally {
      client?.terminate();
      for (const socket of server.clients) socket.terminate();
      await new Promise(resolve => server.close(resolve));
    }
  });
}

test("Joi rejects unsafe message keys and template prototype replacement", () => {
  probe(`
    const assert = require("node:assert/strict");
    const Joi = require(${JSON.stringify(installed("joi"))});
    for (const payload of [
      JSON.parse('{"__proto__":{"number.base":"polluted"}}'),
      JSON.parse('{"__proto__":"polluted"}'),
      { ["__proto__"]: Joi.x("polluted") },
    ]) assert.throws(() => Joi.any().messages(payload), /__proto__/);
    Joi.any().messages(JSON.parse('{"constructor":{"fixturePollution":"polluted"}}'));
    assert.equal(Object.fixturePollution, undefined);
    assert.equal({}.fixturePollution, undefined);
    const result = Joi.object().rename(/^x-(.+)$/, Joi.x("{#1}"), { multiple: true })
      .validate({ "x-__proto__": { fixturePollution: true } });
    assert.equal(Object.getPrototypeOf(result.value), Object.prototype);
    assert.equal(result.value.fixturePollution, undefined);
    assert.equal(Joi.number().min(3).messages({ "number.min": "Too small" })
      .validate(1).error.message, "Too small");
  `);
});

test("Joi email and ISO-date validation finish promptly on adversarial strings", () => {
  probe(`
    const assert = require("node:assert/strict");
    const Joi = require(${JSON.stringify(installed("joi"))});
    assert.ok(Joi.string().email({ multiple: true }).validate(" ".repeat(500000)).error);
    Joi.string().isoDate().validate("2026-12-04T12:00:00." + "1".repeat(300000) + "Z");
    assert.equal(Joi.string().email({ multiple: true })
      .validate("one@example.com, two@example.com").error, undefined);
    assert.equal(Joi.string().isoDate().validate("2026-12-04T12:00:00Z").error, undefined);
  `);
});

test("Terser includes input source text only with explicit includeSources", async () => {
  const terser = require(installed("terser"));
  const marker = "FIXTURE_SOURCE_NOT_A_REAL_SECRET";
  const inputMap = {
    version: 3, sources: ["original.ts"], names: [], mappings: "AAAA",
    sourcesContent: [`// ${marker}\nconsole.log(1);`],
  };
  for (const includeSources of [undefined, false, true]) {
    const result = await terser.minify({ "input.js": "console.log(1);" }, {
      sourceMap: { content: inputMap, ...(includeSources === undefined ? {} : { includeSources }) },
    });
    assert.ok(result.code.includes("console.log"));
    assert.equal(result.map.includes(marker), includeSources === true);
  }
});

test("Forge rejects unsupported RSA private-key versions and extra primes", () => {
  const forge = apiRequire("node-forge");
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 65537 });
  for (const mode of ["version", "otherPrimes"]) {
    const key = forge.pki.privateKeyToAsn1(keys.privateKey);
    if (mode === "version") key.value[0].value = "\x01";
    else key.value.push(forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, []));
    assert.throws(() => forge.pki.privateKeyFromAsn1(key), /two-prime/i);
    const pem = forge.pem.encode({ type: "RSA PRIVATE KEY", body: forge.asn1.toDer(key).getBytes() });
    assert.throws(() => forge.pki.privateKeyFromPem(pem), /two-prime/i);
  }
  const normal = forge.pki.privateKeyFromPem(forge.pki.privateKeyToPem(keys.privateKey));
  const md = forge.md.sha256.create().update("fixture");
  assert.equal(keys.publicKey.verify(md.digest().getBytes(), normal.sign(md)), true);
});

test("passkit generates a signed fixture pass with upgraded Joi and Forge", () => {
  const forge = apiRequire("node-forge");
  const passkit = apiRequire("passkit-generator");
  // Self-signed fixture certificates only: no wallet secrets, accounts or network.
  const keys = forge.pki.rsa.generateKeyPair({ bits: 1024, e: 65537 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date("2026-01-01");
  cert.validity.notAfter = new Date("2030-01-01");
  const subject = [{ name: "commonName", value: "Dependency test fixture" }];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const certificate = Buffer.from(forge.pki.certificateToPem(cert));
  const pass = new passkit.PKPass({
    "icon.png": Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
  }, {
    wwdr: certificate, signerCert: certificate,
    signerKey: Buffer.from(forge.pki.privateKeyToPem(keys.privateKey)),
  }, {
    formatVersion: 1, passTypeIdentifier: "pass.example.fixture", serialNumber: "security-fixture",
    teamIdentifier: "TEAMFIXTURE", organizationName: "Test fixture", description: "Security regression",
  });
  pass.type = "generic";
  pass.primaryFields.push({ key: "fixture", label: "TEST ONLY", value: "Fixture" });
  assert.equal(pass.getAsBuffer().subarray(0, 2).toString(), "PK");
});

// Build raw headers so the archive creator cannot sanitize hostile fixtures.
function archive(entries) {
  const chunks = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body ?? "");
    const header = Buffer.alloc(512);
    header.write(entry.path, 0, 100);
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(body.length.toString(8).padStart(11, "0") + "\0", 124);
    header.write("00000000000\0", 136);
    header.fill(32, 148, 156);
    header.write(entry.type ?? "0", 156);
    if (entry.linkpath) header.write(entry.linkpath, 157, 100);
    header.write("ustar\0", 257);
    header.write("00", 263);
    const sum = header.reduce((a, b) => a + b, 0);
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    chunks.push(header, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  return Buffer.concat([...chunks, Buffer.alloc(1024)]);
}
function paxRecord(key, value) {
  const payload = `${key}=${value}\n`;
  let length = Buffer.byteLength(payload) + 2;
  while (Buffer.byteLength(`${length} ${payload}`) !== length) {
    length = Buffer.byteLength(`${length} ${payload}`);
  }
  return `${length} ${payload}`;
}
function temporary() { return fs.mkdtempSync(path.join(os.tmpdir(), "dependency-security-")); }

test("Expo SDK 54 streams tar 8 extraction with hashing, filtering and template renaming", async () => {
  const { extractNpmTarballAsync } = cliRequire("./build/src/utils/npm.js");
  const data = archive([
    { path: "package/package.json", body: '{"name":"fixture"}' },
    { path: "package/gitignore", body: "node_modules\n" },
    { path: "package/HelloWorld.txt", body: "renamed fixture" },
    { path: "package/skip.txt", body: "must not extract" },
  ]);
  const cwd = temporary();
  try {
    const digest = await extractNpmTarballAsync(Readable.from([data]), {
      cwd, name: "Fixture", filter: name => !name.endsWith("skip.txt"), checksumAlgorithm: "sha256",
    });
    assert.equal(digest, crypto.createHash("sha256").update(data).digest("hex"));
    assert.equal(fs.readFileSync(path.join(cwd, ".gitignore"), "utf8"), "node_modules\n");
    assert.equal(fs.readFileSync(path.join(cwd, "Fixture.txt"), "utf8"), "renamed fixture");
    assert.equal(fs.existsSync(path.join(cwd, "skip.txt")), false);
    const selected = path.join(cwd, "selected");
    await extractNpmTarballAsync(Readable.from([data]), {
      cwd: selected, name: "Fixture", fileList: ["package/HelloWorld.txt"],
    });
    assert.deepEqual(fs.readdirSync(selected), ["Fixture.txt"]);
    const broken = new Readable({ read() { this.destroy(new Error("fixture stream failure")); } });
    await assert.rejects(extractNpmTarballAsync(broken, { cwd, name: "" }), /fixture stream failure/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("tar refuses nested symlink escapes and traversal without writing outside its root", async () => {
  const dir = temporary();
  const cwd = path.join(dir, "out");
  const outside = path.join(dir, "outside");
  fs.mkdirSync(cwd);
  fs.mkdirSync(outside);
  try {
    const data = archive([
      { path: "a", type: "2", linkpath: "." },
      { path: "nested", type: "5" },
      { path: "nested/escape", type: "2", linkpath: "../a/../outside" },
      { path: "nested/escape/owned.txt", body: "unsafe" },
      { path: "../outside/traversal.txt", body: "unsafe" },
      { path: "safe.txt", body: "safe" },
    ]);
    await tar.extract({ input: data, cwd });
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(fs.readFileSync(path.join(cwd, "safe.txt"), "utf8"), "safe");
    const link = path.join(cwd, "nested/escape");
    if (fs.existsSync(link) && fs.lstatSync(link).isSymbolicLink()) {
      assert.ok(fs.realpathSync(link).startsWith(cwd + path.sep));
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("tar reads PAX by record length and does not accept forged newline attributes", async () => {
  const data = archive([
    { path: "PaxHeader", type: "x", body: paxRecord("comment", "fixture\npath=forged.txt") },
    { path: "safe.txt", body: "safe" },
  ]);
  const names = [];
  for await (const entry of tar.entries(data)) names.push(entry.path);
  assert.deepEqual(names, ["safe.txt"]);
});

test("tar bounds deep link reservations and rejects non-finite PAX sizes", () => {
  probe(`
    const assert = require("node:assert/strict");
    const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
    const tar = require(${JSON.stringify(installed("tar"))});
    ${archive.toString()}
    ${paxRecord.toString()}
    (async () => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "tar-depth-"));
      try {
        await tar.extract({ cwd, input: archive([
          { path: "LongLink", type: "K", body: "a/".repeat(20000) + "\\0" },
          { path: "deep-link", type: "2" },
          { path: "safe.txt", body: "safe" },
        ]) });
        assert.equal(fs.existsSync(path.join(cwd, "deep-link")), false);
        assert.equal(fs.readFileSync(path.join(cwd, "safe.txt"), "utf8"), "safe");
        let rejected = false;
        try {
          for await (const entry of tar.entries(archive([
            { path: "PaxHeader", type: "x", body: paxRecord("size", "Infinity") },
            { path: "bad.txt" },
          ]))) assert.ok(Number.isFinite(entry.size));
        } catch (error) { assert.ok(error instanceof Error); rejected = true; }
        assert.ok(rejected, "non-finite size must be rejected");
      } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `);
});
