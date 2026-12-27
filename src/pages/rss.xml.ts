import rss from "@astrojs/rss";
import { loadRecipes } from "../lib/catalog.mjs";
import { articleHtml } from "../lib/recipe-view.mjs";
import { SITE, SITE_DESCRIPTION, newestFirst, pubDate } from "../lib/feeds.mjs";

// RSS 2.0. The full recipe goes in content:encoded; the recipe URL is the permalink GUID.
export function GET() {
  const recipes = newestFirst(loadRecipes());
  return rss({
    title: SITE.name,
    description: SITE_DESCRIPTION,
    site: SITE.url,
    trailingSlash: true,
    customData: "<language>en-us</language><copyright>Recipe text CC BY-SA 4.0; code MIT</copyright>",
    items: recipes.map((r) => ({
      title: r.name,
      link: r.url,
      pubDate: pubDate(r),
      description: r.description ?? "",
      content: articleHtml(r),
      categories: [...(r.meal_type ?? []), ...(r.cuisine ? [r.cuisine] : [])],
    })),
  });
}
