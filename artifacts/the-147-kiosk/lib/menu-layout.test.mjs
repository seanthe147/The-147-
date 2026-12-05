import test from "node:test";
import assert from "node:assert/strict";
import { getMenuLayout } from "./menu-layout.ts";

test("landscape Sunmi sizes keep four products and a right-hand basket", () => {
  for (const [width, height] of [[1920, 1080], [1280, 720], [960, 540], [800, 480], [640, 360]]) {
    const initial = getMenuLayout(width, height, 0);
    const gridWidth = width - initial.basketWidth - initial.categoryWidth;
    const layout = getMenuLayout(width, height, gridWidth);
    assert.equal(layout.basketCompact, false);
    assert.equal(layout.columns, 4);
    assert(layout.tileWidth >= 48, `${width}: product targets are too small`);
    assert(Math.abs(layout.tileWidth * 4 + 68 - gridWidth) < 0.01);
    assert(layout.basketWidth >= 260);
  }
});

test("portrait and phone widths retain a bounded bottom basket", () => {
  for (const [width, height] of [[402, 874], [540, 960], [600, 360]]) {
    assert.equal(getMenuLayout(width, height, 300).basketCompact, true);
  }
});
