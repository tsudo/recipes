import { loadRecipes } from "../../lib/catalog.mjs";
import { markdown } from "../../lib/formats.mjs";

export function getStaticPaths() {
  return loadRecipes().map((r) => ({ params: { slug: r.slug }, props: { r } }));
}

export function GET({ props }) {
  return new Response(markdown(props.r), { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
