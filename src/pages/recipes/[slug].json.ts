import { loadRecipes } from "../../lib/catalog.mjs";

export function getStaticPaths() {
  return loadRecipes().map((r) => ({ params: { slug: r.slug }, props: { r } }));
}

export function GET({ props }) {
  return new Response(JSON.stringify(props.r, null, 2) + "\n", { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
