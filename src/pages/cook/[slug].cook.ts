import { loadRecipes } from "../../lib/catalog.mjs";
import { cooklang } from "../../lib/formats.mjs";

export function getStaticPaths() {
  return loadRecipes().map((r) => ({ params: { slug: r.slug }, props: { r } }));
}

export function GET({ props }) {
  return new Response(cooklang(props.r), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
