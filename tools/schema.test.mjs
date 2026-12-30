// Every exported record conforms to the public schema, and the schema rejects a private field.
// Checks export/recipes/ by default; RECIPES_DIR points it at a local preview export.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "./schema.mjs";
import { publicRecord } from "../src/lib/catalog.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = resolve(ROOT, process.env.RECIPES_DIR || "export/recipes");

const minimal = {
  name: "Test Stew",
  slug: "test-stew",
  ingredients: [{ item: "butter", display: "1 tbsp butter", qty: "1 tbsp", qty_num: 1, qty_unit: "tbsp", scalable: true }],
  instructions: [{ step: 1, text: "Melt the butter." }],
  provenance: { credit: "none", created: "2026-12-07" },
  export_version: 1,
  url: "https://recipes.keithcrawford.me/recipes/test-stew/",
  license: "CC BY-SA 4.0",
  safety: [],
};

test("a minimal record passes", () => {
  assert.deepEqual(validate(minimal), []);
});

test("private or unknown fields fail, at any depth", () => {
  assert.match(validate({ ...minimal, house: { publish: true } }).join("\n"), /field house is not part of the public record/);
  const bad = structuredClone(minimal);
  bad.ingredients[0].store = "somewhere";
  assert.match(validate(bad).join("\n"), /\$\.ingredients\[0\]: field store/);
  assert.match(validate({ ...minimal, provenance: { credit: "none", private_links: [] } }).join("\n"), /private_links/);
});

test("wrong shapes fail", () => {
  assert.ok(validate({ ...minimal, slug: "Bad Slug" }).length);
  assert.ok(validate({ ...minimal, url: "https://example.com/x/" }).length);
  assert.ok(validate({ ...minimal, contains: ["milk"] }).length);
  assert.ok(validate({ ...minimal, instructions: [] }).length);
});

test("every exported record conforms", { skip: !existsSync(DIR) && `no records at ${DIR}` }, () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json"));
  const problems = files.flatMap((f) => validate(publicRecord(JSON.parse(readFileSync(join(DIR, f), "utf8")))).map((e) => `${f} ${e}`));
  assert.deepEqual(problems, []);
});
