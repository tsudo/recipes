// The exported allergen lists leave some allergens out (December 2026). So no form of a recipe may say
// what it contains, or that it is free of something, and each must tell the reader to check labels.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRecipes, publicRecord } from "../src/lib/catalog.mjs";
import { articleHtml, pageHtml, shareText, ingredientsCardHtml, stepsCardHtml, ogHtml, NOTICE } from "../src/lib/recipe-view.mjs";
import { markdown, cooklang } from "../src/lib/formats.mjs";
import { SAFETY_TEXT } from "../src/lib/feeds.mjs";
import { SCHEMA } from "./schema.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLAIM = /contains line|contains:|contains none|nine major|class="contains"|"contains"/i;
// The same promise written by hand in a tip or a variation: "nut-free", "gluten free", "contains peanuts".
const FOOD = "gluten|wheat|dairy|milk|lactose|eggs?|(?:tree )?nuts?|peanuts?|soy(?:beans?)?|sesame|fish|(?:crustacean )?shellfish|allergens?";
const PROMISE = new RegExp(`\\b(?:${FOOD})[- ]free\\b|\\bfree (?:of|from) (?:${FOOD})\\b|\\bcontains? (?:no )?(?:${FOOD})\\b`, "i");
const LABELS = /check them for allergens/;

// A made-up record that still has the list, as the export files do.
const old = {
  name: "Test stew",
  slug: "test-stew",
  url: "https://recipes.keithcrawford.me/recipes/test-stew/",
  license: "CC BY-SA 4.0",
  contains: ["milk"],
  ingredients: [{ item: "butter", qty: "1 tbsp", display: "1 tbsp butter" }],
  instructions: [{ step: 1, text: "Melt the butter." }],
};

const forms = (r) => ({
  page: articleHtml(r),
  print: pageHtml(r, ""),
  text: shareText(r),
  markdown: markdown(r),
  cooklang: cooklang(r),
  "ingredients card": ingredientsCardHtml(r, ""),
  "steps card": stepsCardHtml(r, "", 1, r.instructions.length, 1, 1),
  "link picture": ogHtml(r, ""),
});

test("the list never leaves the record", () => {
  assert.ok(!("contains" in publicRecord(old)));
  assert.deepEqual(loadRecipes().filter((r) => "contains" in r).map((r) => r.slug), []);
  assert.ok(!("contains" in SCHEMA.properties) && !SCHEMA.required.includes("contains"));
});

test("no form of any recipe says what it contains, even when the record has the list", () => {
  for (const r of [old, ...loadRecipes()]) {
    for (const [form, out] of Object.entries(forms(r))) assert.ok(!CLAIM.test(out), `${r.slug}: ${form}: ${CLAIM.exec(out)?.[0]}`);
  }
});

test("page, print, text, Markdown and Cooklang tell the reader to check labels", () => {
  const f = forms(old);
  for (const form of ["page", "print", "text", "markdown", "cooklang"]) assert.match(f[form], LABELS, form);
  for (const text of [NOTICE, SAFETY_TEXT]) {
    assert.match(text, LABELS);
    assert.doesNotMatch(text, CLAIM);
  }
});

test("no sentence of a recipe promises that it is free of an allergen, or names one it contains", () => {
  const wrong = ["Gluten-free: use only corn", "for a nut-free batch", "Peanut-free: use", "Contains peanuts; check", "free of dairy", "contains no eggs"];
  for (const line of wrong) assert.match(line, PROMISE);
  for (const line of ["free-form", "fat-free sour cream", "salt-free blend", "a pea-free portion", "free of runny egg"]) assert.doesNotMatch(line, PROMISE);
  for (const r of loadRecipes()) {
    const text = JSON.stringify(publicRecord(r));
    assert.ok(!PROMISE.test(text), `${r.slug}: ${PROMISE.exec(text)?.[0]}`);
  }
});

// Runs only after a build.
const DIST = join(ROOT, "dist");
test("no text file of the built site carries the list or the line", { skip: !existsSync(DIST) && "no dist" }, () => {
  const files = readdirSync(DIST, { recursive: true }).filter((f) => /\.(html|txt|md|json|xml|cook|css)$/.test(f));
  assert.ok(files.length > 100, `only ${files.length} files`);
  assert.deepEqual(files.filter((f) => CLAIM.test(readFileSync(join(DIST, f), "utf8"))), [], "run pnpm build first if dist is old");
});
