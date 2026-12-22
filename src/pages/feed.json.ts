import { loadRecipes } from "../lib/catalog.mjs";
import { articleHtml, shareText } from "../lib/recipe-view.mjs";
import { SITE, SITE_DESCRIPTION, pubDate, updatedDate } from "../lib/feeds.mjs";

// JSON Feed 1.1 (https://www.jsonfeed.org/version/1.1/). The recipe URL is the item id.
export function GET() {
  const recipes = [...loadRecipes()].sort((a, b) => pubDate(b) - pubDate(a) || a.name.localeCompare(b.name));
  const feed = {
    version: "https://jsonfeed.org/version/1.1",
    title: SITE.name,
    home_page_url: `${SITE.url}/`,
    feed_url: `${SITE.url}/feed.json`,
    description: SITE_DESCRIPTION,
    language: "en-US",
    authors: [{ name: SITE.owner, url: "https://keithcrawford.me" }],
    items: recipes.map((r) => ({
      id: r.url,
      url: r.url,
      title: r.name,
      summary: r.description,
      content_html: articleHtml(r),
      content_text: shareText(r),
      image: `${SITE.url}/recipes/${r.slug}-og.png`,
      date_published: pubDate(r).toISOString(),
      date_modified: updatedDate(r).toISOString(),
      tags: [...new Set([...(r.meal_type ?? []), ...(r.cuisine ? [r.cuisine] : []), ...(r.tags ?? [])])],
    })),
  };
  return new Response(JSON.stringify(feed, null, 2) + "\n", { headers: { "Content-Type": "application/feed+json; charset=utf-8" } });
}
