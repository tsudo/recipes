// jsonld.mjs — schema.org Recipe for one exported record. Pure; the page embeds the result.

import { SITE, fractions } from "./recipe-view.mjs";
import { label } from "./catalog.mjs";

const LICENSES = {
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  CC0: "https://creativecommons.org/publicdomain/zero/1.0/",
  "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
};

export function licenseUrl(name) {
  const url = LICENSES[name];
  if (!url) throw new Error(`jsonld: unknown license ${JSON.stringify(name)}`);
  return url;
}

const iso = (min) => (Number.isFinite(min) && min > 0 ? `PT${Math.round(min)}M` : undefined);

export function recipeJsonLd(r) {
  const t = r.timing ?? {};
  const base = `${SITE.url}/recipes/${r.slug}`;
  const ld = {
    "@context": "https://schema.org",
    "@type": "Recipe",
    name: r.name,
    description: r.description,
    url: r.url,
    image: [`${base}-og.png`, `${base}-card-1.png`],
    author: { "@type": "Person", name: SITE.owner, url: "https://keithcrawford.me" },
    publisher: { "@type": "Person", name: SITE.owner },
    datePublished: r.provenance?.created,
    dateModified: r.provenance?.updated ?? r.provenance?.created,
    license: licenseUrl(r.license),
    prepTime: iso(t.prep_time_min),
    cookTime: iso(t.cook_time_min),
    totalTime: iso(t.total_time_min),
    recipeYield: r.serves ? `${r.serves} servings` : r.yield,
    recipeCategory: (r.meal_type ?? []).map(label),
    recipeCuisine: r.cuisine ? label(r.cuisine) : undefined,
    keywords: [...new Set([...(r.proteins ?? []), ...(r.main_veg ?? []), ...(r.tags ?? [])].map(label))].join(", ") || undefined,
    recipeIngredient: (r.ingredients ?? []).map((i) => fractions(i.display)),
    recipeInstructions: (r.instructions ?? []).map((s, n) => ({
      "@type": "HowToStep",
      position: n + 1,
      text: fractions(s.text),
      url: `${r.url}#step-${n + 1}`,
    })),
    isBasedOn: (r.provenance?.source_urls ?? [])[0],
    creditText: r.credit_line ?? undefined,
  };
  return ld;
}

/** JSON safe to put inside <script type="application/ld+json">. */
export function scriptJson(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}
