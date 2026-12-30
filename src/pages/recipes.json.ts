import { loadRecipes } from "../lib/catalog.mjs";
import { SITE, SITE_DESCRIPTION, LICENSE_TEXT, SAFETY_TEXT } from "../lib/feeds.mjs";

// The full public catalog: every exported record, without the allergen list (see publicRecord).
export function GET() {
  const recipes = loadRecipes();
  const body = {
    site: SITE.url,
    description: SITE_DESCRIPTION,
    license: LICENSE_TEXT,
    safety: SAFETY_TEXT,
    schema: `${SITE.url}/schema/recipe.public.schema.json`,
    count: recipes.length,
    recipes,
  };
  return new Response(JSON.stringify(body) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
