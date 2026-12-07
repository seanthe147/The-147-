/** Logical device pixels, not the panel's advertised physical resolution. */
export function getMenuLayout(width: number, height: number, gridWidth: number) {
  const basketCompact = width < 640 || width <= height;
  const basketWidth = Math.round(Math.min(380, Math.max(260, width * 0.27)));
  const categoryWidth = Math.round(Math.min(180, Math.max(104, width * 0.14)));
  const columns = !basketCompact ? 4
    : gridWidth >= 640 ? 4 : gridWidth >= 540 ? 3 : gridWidth >= 360 ? 2 : 1;
  return {
    basketCompact, basketWidth, categoryWidth, columns,
    tileWidth: Math.max(0, (gridWidth - 32 - (columns - 1) * 12) / columns),
  };
}
