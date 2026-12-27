// feeds.mjs — shared text for the feeds and the agent files.

import { SITE, NOTICE } from "./recipe-view.mjs";

export const SITE_DESCRIPTION =
  "Recipes from Keith Crawford's kitchen, written as standard recipe text. Each one prints on two pages or fewer and comes as a web page, PDF, share cards, Markdown, JSON and Cooklang.";

export const LICENSE_TEXT =
  "Recipe text is licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/): share and adapt it with credit and a link, under the same license. Site code is MIT. A recipe adapted from a published source credits that source on the recipe.";

export const SAFETY_TEXT = `${NOTICE} Safe internal temperatures follow USDA guidance; where a recipe pulls meat early for carryover cooking, it says so and gives the final safe temperature.`;

/** Feed dates: the record's created date at midnight UTC. */
export function pubDate(r) {
  return new Date(`${r.provenance?.created ?? r.provenance?.updated ?? "2026-01-01"}T00:00:00Z`);
}

export function updatedDate(r) {
  return new Date(`${r.provenance?.updated ?? r.provenance?.created ?? "2026-01-01"}T00:00:00Z`);
}

/** Newest published first, then by name. The home page and both feeds share this order. A later
 * edit does not make a recipe new, so the updated date is not used. */
export function newestFirst(recipes) {
  return [...recipes].sort((a, b) => pubDate(b) - pubDate(a) || a.name.localeCompare(b.name));
}

export { SITE };
