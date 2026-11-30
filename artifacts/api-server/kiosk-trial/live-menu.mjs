// Read-only public catalogue access. No credentials, customer data, or write routes.
export const LIVE_MENU_URL = "https://the147bradford.replit.app/api/menu";

export function createLiveMenuLoader({ fetchMenu = fetch, now = Date.now } = {}) {
  let cached;
  let expires = 0;
  let pending;
  return async function loadMenu() {
    if (cached && now() < expires) return cached;
    if (pending) return pending;
    pending = (async () => {
      const response = await fetchMenu(LIVE_MENU_URL, {
        method: "GET", redirect: "error", credentials: "omit",
        signal: AbortSignal.timeout(10_000),
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error("Live menu is unavailable");
      const value = await response.json();
      if (!Array.isArray(value) || !value.every(category =>
        category && typeof category.id === "string" && typeof category.name === "string" &&
        Array.isArray(category.items) && category.items.every(item =>
          item && typeof item.variationId === "string" && typeof item.name === "string" &&
          Number.isSafeInteger(item.price) && item.price >= 0 &&
          (item.modifiers == null || (Array.isArray(item.modifiers) && item.modifiers.every(list =>
            list && Array.isArray(list.options) && list.options.every(option =>
              option && typeof option.id === "string" && Number.isSafeInteger(option.price) && option.price >= 0
            )
          )))
        )
      )) throw new Error("Live menu response is invalid");
      cached = value.filter(category => !category.kioskHidden).map(category => ({
        ...category, items: category.items.filter(item => !item.kioskHidden),
      }));
      expires = now() + 60_000;
      return cached;
    })();
    try { return await pending; } finally { pending = undefined; }
  };
}
