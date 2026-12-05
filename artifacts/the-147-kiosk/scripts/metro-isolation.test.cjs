const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const config = require("../metro.config");

test("a clean kiosk install declares and resolves its SDK-matched Babel preset", () => {
  const manifest = require("../package.json");
  const expo = require("expo/package.json");
  assert.equal(manifest.devDependencies["babel-preset-expo"], expo.dependencies["babel-preset-expo"]);
  assert.match(require("babel-preset-expo/package.json").version, /^54\./);
  const { code } = require("@babel/core").transformSync("export const amount: number = 100;", {
    filename: path.resolve(__dirname, "../preset-check.ts"),
    configFile: path.resolve(__dirname, "../babel.config.js"),
  });
  assert(!code.includes(": number"));
});

test("kiosk resolves its own React and native runtime, not a sibling app's peers", () => {
  for (const name of ["react", "react-dom", "react-native", "react-native-web", "@tanstack/react-query"]) {
    const result = config.resolver.resolveRequest({
      resolveRequest: (_context, target, platform) => ({ filePath: target, platform }),
    }, name, "android");
    const expected = path.dirname(require.resolve(`${name}/package.json`));
    assert.equal(result.filePath, expected);
    assert.equal(result.platform, "android");
  }
});
test("native deep imports are left to Metro's platform-aware resolver", () => {
  const result = config.resolver.resolveRequest({
    resolveRequest: (_context, target) => target,
  }, "react-native/Libraries/Utilities/Platform", "android");
  assert.equal(result, path.join(path.dirname(require.resolve("react-native/package.json")), "Libraries/Utilities/Platform"));
});
