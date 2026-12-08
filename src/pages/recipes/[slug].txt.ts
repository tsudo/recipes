import { loadRecipes } from "../../lib/catalog.mjs";
import { shareText } from "../../lib/recipe-view.mjs";

export function getStaticPaths() {
  return loadRecipes().map((r) => ({ params: { slug: r.slug }, props: { r } }));
}

export function GET({ props }) {
  return new Response(shareText(props.r), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
