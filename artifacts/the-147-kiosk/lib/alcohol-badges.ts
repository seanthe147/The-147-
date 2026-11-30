import type { MenuCategory, MenuItem } from "../types/menu";

const normalise = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const alcoholFree = /\b(?:non[\s-]*alcoholic|alcohol[\s-]*free|alc[\s-]*free|mocktail|becks\s+blue|zero)\b|\b0(?:\.0+)?\s*%/;
const alcoholicCategory = /\b(?:beer|beers|cider|ciders|wine|wines|fizz|champagne|spirits|liqueurs|cocktails|shots|bombs)\b/;
const alcoholName = /\b(?:vodka|gin|rum|whisky|whiskey|tequila|sambuca|liqueur|cognac|brandy|prosecco|champagne|wine|cider|martini|daiquiri|woo\s*woo|bailey'?s|irish\s+coffee|beer[\s-]*battered|rum[\s-]*(?:and|&)?[\s-]*raisin)\b/;
// Bottles is a mixed category at this venue: it also contains tonic, J20,
// alcohol-free beer and cider. Never classify the whole category as alcoholic.
const alcoholicBrands = /\b(?:asahi|birra\s+moretti|bud\s+light|carling|coors|corona|fosters|galway\s+irish\s+stout|hawkstone|heineken|madri|neck\s+oil|stella|guinness|john\s+smiths|aspall|kopp?ar?berg|koppaberg|old\s+mout|rekorderlig|thatcher'?s?|bacardi|hooch|reef|smirnoff\s+ice|vk|wkd)\b/;

export function needs18PlusBadge(item: MenuItem, categoryName: string): boolean {
  // Manager-set warnings remain authoritative (including other restricted goods).
  if (item.is18Plus) return true;
  if (item.variants?.some(variant => needs18PlusBadge(variant, categoryName))) return true;
  const name = normalise(`${item.name} ${item.variationName ?? ""}`);
  const description = normalise(item.description ?? "");
  // Product labels win over imported description prose: some regular VK and
  // Baby Guinness descriptions incorrectly claim 0% ABV in this catalogue.
  if (alcoholFree.test(name)) return false;
  const abv = [...`${name} ${description}`.matchAll(/(?:\babv\s*[:=]?\s*)?(\d+(?:\.\d+)?)\s*%\s*(?:abv|alc(?:ohol)?(?:\s+by\s+volume)?)\b|\babv\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%/g)];
  if (abv.some(match => Number(match[1] ?? match[2]) > 0)) return true;
  const category = normalise(categoryName);
  if (!/\blow\s*(?:&|and)\s*no\b/.test(category) && alcoholicCategory.test(category)) return true;
  if (/\bbottles\b/.test(category) && /^magnum\b/.test(name)) return true;
  return alcoholName.test(name) || alcoholicBrands.test(name) ||
    /\b(?:contains?|made\s+with|with|in)\s+(?:[\w'-]+\s+){0,2}(?:vodka|gin|rum|whisky|whiskey|tequila|brandy|cognac|beer|ale|wine|bailey'?s)\b/.test(description);
}

export function withAlcoholBadges(categories: MenuCategory[], parent = ""): MenuCategory[] {
  return categories.map(category => {
    const path = `${parent} ${category.name}`;
    return {
      ...category,
      items: category.items.map(item => ({ ...item, is18Plus: needs18PlusBadge(item, path) })),
      ...(category.subcategories ? { subcategories: withAlcoholBadges(category.subcategories, path) } : {}),
    };
  });
}
