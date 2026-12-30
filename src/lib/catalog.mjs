// catalog.mjs — reads the exported records the site is built from. The build reads only
// `export/recipes/` (or RECIPES_DIR for a local preview export) and fails on anything malformed,
// so a bad export stops the deploy instead of shipping a broken page.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { SITE } from "./recipe-view.mjs";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function recipesDir() {
  return resolve(process.cwd(), process.env.RECIPES_DIR || "export/recipes");
}

/**
 * A record as the site shows it. The export still has a `contains` list of allergens. It leaves some
 * out, so nothing the site serves may carry it.
 */
export function publicRecord({ contains, ...r }) {
  return r;
}

function check(r, file) {
  const fail = (why) => {
    throw new Error(`catalog: ${file}: ${why}`);
  };
  if (!r || typeof r !== "object") fail("not an object");
  if (typeof r.slug !== "string" || !SLUG.test(r.slug)) fail("slug must be lowercase kebab-case");
  if (file !== `${r.slug}.json`) fail(`file name does not match slug ${r.slug}`);
  if (typeof r.name !== "string" || !r.name || !Array.isArray(r.ingredients) || !Array.isArray(r.instructions)) fail("name, ingredients and instructions are required");
  if (r.url !== `${SITE.url}/recipes/${r.slug}/`) fail(`url must be ${SITE.url}/recipes/${r.slug}/`);
  if (!LICENSES.has(r.license)) fail(`license must be one of: ${[...LICENSES].join(", ")}`);
  const DATE = /^\d{4}-\d{2}-\d{2}/;
  if (!r.provenance || typeof r.provenance.created !== "string" || !DATE.test(r.provenance.created)) fail("provenance.created (a date) is required");
  if (r.provenance.updated !== undefined && (typeof r.provenance.updated !== "string" || !DATE.test(r.provenance.updated))) fail("provenance.updated must be a date");
  for (const u of r.provenance.source_urls ?? []) {
    if (typeof u !== "string" || !/^https:\/\/[^\s<>"]+$/.test(u)) fail("every provenance.source_urls entry must be an https URL");
  }
  return r;
}

// The licenses schema/recipe.public.schema.json allows.
const LICENSES = new Set(["CC BY-SA 4.0", "Public domain"]);

function readJson(file, label) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`catalog: ${label} is not readable JSON (${e.name})`);
  }
}

let cache = null;

/** Every exported record, most recently updated first, then by name. For newest, see newestFirst. */
export function loadRecipes() {
  if (cache) return cache;
  const dir = recipesDir();
  if (!existsSync(dir)) throw new Error(`catalog: recipes folder not found: ${dir} (set RECIPES_DIR for a preview export)`);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  const out = files.map((f) => publicRecord(check(readJson(join(dir, f), f), f)));
  const when = (r) => r.provenance?.updated ?? r.provenance?.created ?? "";
  out.sort((a, b) => when(b).localeCompare(when(a)) || a.name.localeCompare(b.name));
  cache = out;
  return out;
}

/** Slugs taken down after publication; each gets a /removed/<slug>/ page. Kept by tools/publish.mjs. */
export function loadRemoved() {
  const f = resolve(process.cwd(), "data", "removed.json");
  if (!existsSync(f)) throw new Error("catalog: data/removed.json is missing; it must exist, even as []");
  const list = readJson(f, "data/removed.json");
  if (!Array.isArray(list)) throw new Error("catalog: data/removed.json must be an array");
  const bad = list.findIndex((x) => !SLUG.test(x?.slug ?? ""));
  if (bad >= 0) throw new Error(`catalog: data/removed.json entry ${bad} has no valid slug`);
  const live = new Set(loadRecipes().map((r) => r.slug));
  return list.filter((x) => !live.has(x.slug));
}

const LABEL = {
  "oven-standard": "Oven",
  stovetop: "Stovetop",
  "dutch-oven": "Dutch oven",
  "slow-cooker": "Slow cooker",
  "pressure-cooker": "Pressure cooker",
  "air-fryer": "Air fryer",
  "sheet-pan": "Sheet pan",
  grill: "Grill",
  smoker: "Smoker",
};

/** "chicken-thighs" -> "Chicken thighs"; known equipment ids get their own label. */
export function label(id) {
  if (LABEL[id]) return LABEL[id];
  const s = String(id).replace(/-/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Search filters for one recipe, as Pagefind filter name -> values. */
export function facets(r) {
  const method = [];
  const c = r.classification ?? {};
  if (c.one_pot) method.push("One pot");
  if (c.sheet_pan) method.push("Sheet pan");
  if (c.prep_ahead) method.push("Make ahead");
  return {
    Meal: (r.meal_type ?? []).map(label),
    Cuisine: r.cuisine ? [label(r.cuisine)] : [],
    Protein: (r.proteins ?? []).map(label),
    Time: r.time_bucket ? [r.time_bucket] : [],
    Equipment: (r.equipment ?? []).map(label),
    Difficulty: c.difficulty ? [label(c.difficulty)] : [],
    Method: method,
    Tags: (r.tags ?? []).map(label),
  };
}
