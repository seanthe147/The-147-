const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const config = require("../app.json").expo;
const pluginPath = path.join(path.dirname(require.resolve("expo-navigation-bar/package.json")), "plugin/build/withNavigationBar.js");
const { setStrings, resolveProps } = require(pluginPath);

test("installed SDK-54 navigation plugin generates hidden, transient-swipe startup resources idempotently", () => {
  const [, props] = config.plugins.find(p => Array.isArray(p) && p[0] === "expo-navigation-bar");
  assert.equal(props.visibility, "hidden");
  assert.equal(props.behavior, "overlay-swipe");
  const resolved = resolveProps(config, props);
  let strings = { resources: { string: [] } };
  strings = setStrings(resolved, strings);
  strings = setStrings(resolved, strings);
  for (const [name, value] of [
    ["expo_navigation_bar_visibility", "hidden"],
    ["expo_navigation_bar_behavior", "overlay-swipe"],
  ]) {
    const entries = strings.resources.string.filter(s => s.$.name === name);
    assert.equal(entries.length, 1);
    assert.equal(entries[0]._, value);
  }
});
