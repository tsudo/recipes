import { loadRecipes } from "../lib/catalog.mjs";
import { markdown } from "../lib/formats.mjs";
import { SITE, SITE_DESCRIPTION, LICENSE_TEXT, SAFETY_TEXT } from "../lib/feeds.mjs";

// Every recipe as Markdown in one file, alphabetical, separated by rules.
export function GET() {
  const recipes = [...loadRecipes()].sort((a, b) => a.name.localeCompare(b.name));
  const head = [`# ${SITE.name}`, "", `> ${SITE_DESCRIPTION}`, "", LICENSE_TEXT, "", SAFETY_TEXT, "", `${recipes.length} recipes follow.`, ""].join("\n");
  const body = recipes.map((r) => markdown(r, 2)).join("\n---\n\n");
  return new Response(`${head}\n---\n\n${body}`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
