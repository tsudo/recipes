import { loadRecipes } from "../lib/catalog.mjs";
import { mdEsc } from "../lib/formats.mjs";
import { SITE, SITE_DESCRIPTION, LICENSE_TEXT, SAFETY_TEXT } from "../lib/feeds.mjs";

// llms.txt (https://llmstxt.org/): what the site is, how to read it, and every recipe as a link
// to its Markdown form.
export function GET() {
  const recipes = [...loadRecipes()].sort((a, b) => a.name.localeCompare(b.name));
  const L = [
    `# ${SITE.name}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    LICENSE_TEXT,
    "",
    SAFETY_TEXT,
    "",
    "Each recipe has a page at /recipes/<slug>/ and the same recipe as .json, .md and .txt at /recipes/<slug>.<ext>. Times are in minutes in the JSON (`timing.total_time_min`). Ingredient quantities that scale carry `qty_num` and `qty_unit`.",
    "",
    "## Data",
    "",
    `- [Full catalog (JSON)](${SITE.url}/recipes.json): every recipe with timing, cuisine, meal type, proteins, equipment and ingredients`,
    `- [Every recipe as Markdown](${SITE.url}/llms-full.txt)`,
    `- [Record format (JSON Schema)](${SITE.url}/schema/recipe.public.schema.json)`,
    `- [RSS](${SITE.url}/rss.xml) and [JSON Feed](${SITE.url}/feed.json)`,
    "",
    "## Recipes",
    "",
    ...recipes.map((r) => `- [${mdEsc(r.name)}](${SITE.url}/recipes/${r.slug}.md)${r.description ? `: ${mdEsc(r.description)}` : ""}`),
    "",
  ];
  return new Response(L.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
