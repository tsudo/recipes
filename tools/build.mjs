#!/usr/bin/env node
// build.mjs — the whole site build: render every record, build the site, index it.
//
//   node tools/build.mjs [--recipes <dir>] [--browser <path>] [--no-render]
//
// 1. Renders each record in export/recipes/ (or --recipes / RECIPES_DIR) to public/recipes/:
//    <slug>.pdf, <slug>-card-N.png, <slug>-og.png. A PDF over 2 pages or an overflowing card
//    fails the build. Files for slugs no longer in the export are deleted, so a removed recipe
//    never ships its old PDF. Unchanged records reuse their last render (.render-cache.json).
// 2. Runs astro build, then pagefind over dist/.
//
// Error and rescue map:
//   recipes dir     | missing                 | exit 2, names the dir
//   render          | fit / launch / network  | exit with render.mjs's code, names the recipe
//   astro, pagefind | non-zero exit           | exit 1, the tool's own output is shown

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync, lstatSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { publicRecord } from "../src/lib/catalog.mjs";
import { render, launch, writeOut, cardSlug, RenderError, CSS } from "./render.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public", "recipes");
const CACHE = join(ROOT, ".render-cache.json");

function args(argv) {
  const a = { recipes: process.env.RECIPES_DIR || "export/recipes", browser: process.env.RECIPES_BROWSER || null, render: true };
  for (let i = 0; i < argv.length; i++) {
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new RenderError(2, `${argv[i]} needs a value`);
      return argv[++i];
    };
    if (argv[i] === "--recipes") a.recipes = value();
    else if (argv[i] === "--browser") a.browser = value();
    else if (argv[i] === "--no-render") a.render = false;
    else throw new RenderError(2, `unexpected argument ${argv[i]}`);
  }
  return a;
}

const sha = (...parts) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p).update("\0");
  return h.digest("hex");
};

function readCache() {
  try {
    return JSON.parse(readFileSync(CACHE, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") console.warn(`render: cache unreadable (${e.name}); rendering everything`);
    return {};
  }
}

/** True when `name` is one of a current record's outputs: <slug>.pdf, <slug>-og.png, <slug>-card-<n>.png. */
function ownFile(name, slugs) {
  const card = cardSlug(name);
  if (card !== null) return slugs.has(card);
  const m = /^(.+)(\.pdf|-og\.png)$/.exec(name);
  return m !== null && slugs.has(m[1]);
}

function readRecord(dir, f) {
  try {
    var r = JSON.parse(readFileSync(join(dir, f), "utf8"));
  } catch (e) {
    throw new RenderError(2, `${f} is not readable JSON (${e.name})`);
  }
  // The slug names output files: it must be kebab-case and match the record's file name.
  if (typeof r?.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.slug) || f !== `${r.slug}.json`) {
    throw new RenderError(2, `${f}: slug must be lowercase kebab-case and match the file name`);
  }
  return publicRecord(r);
}

async function renderAll(dir, browserPath) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  const recipes = files.map((f) => readRecord(dir, f));
  const slugs = new Set(recipes.map((r) => r.slug));
  if (existsSync(OUT) && lstatSync(OUT).isSymbolicLink()) throw new RenderError(2, `${OUT} is a link; refusing to write into it`);
  mkdirSync(OUT, { recursive: true });

  // Drop anything that does not belong to a current record (removed recipes, stray files).
  for (const f of readdirSync(OUT)) {
    if (!lstatSync(join(OUT, f)).isFile()) throw new RenderError(2, `public/recipes/${f} is not a file; remove it by hand`);
    if (!ownFile(f, slugs)) rmSync(join(OUT, f));
  }

  const code = ["src/lib/recipe-view.mjs", "tools/render.mjs", "tools/fonts.mjs"].map((p) => readFileSync(join(ROOT, p), "utf8"));
  const cache = readCache();
  const next = {};
  const todo = [];
  for (const r of recipes) {
    const key = sha(JSON.stringify(r), CSS, ...code);
    const c = cache[r.slug];
    const want = c && c.key === key && Number.isInteger(c.cards) && c.cards > 0
      ? [`${r.slug}.pdf`, `${r.slug}-og.png`, ...Array.from({ length: c.cards }, (_, i) => `${r.slug}-card-${i + 1}.png`)]
      : null;
    if (want && want.every((f) => existsSync(join(OUT, f)))) next[r.slug] = c;
    else todo.push([r, key]);
  }
  console.log(`render: ${recipes.length} recipes, ${todo.length} to render, ${recipes.length - todo.length} unchanged`);
  if (todo.length) {
    const browser = await launch(browserPath);
    try {
      let n = 0;
      for (const [r, key] of todo) {
        let out;
        try {
          out = await render(r, browser);
        } catch (e) {
          const msg = e.message.startsWith(`${r.slug}:`) ? e.message : `${r.slug}: ${e.message}`;
          throw new RenderError(e instanceof RenderError ? e.code : 1, msg);
        }
        delete out[`${r.slug}.html`];
        delete out[`${r.slug}.txt`];
        let names;
        try {
          names = writeOut(OUT, r.slug, out);
        } catch (e) {
          throw new RenderError(e instanceof RenderError ? e.code : 2, `${r.slug}: ${e.message}`);
        }
        next[r.slug] = { key, cards: names.filter((f) => cardSlug(f) === r.slug).length };
        if (++n % 20 === 0) console.log(`render: ${n}/${todo.length}`);
      }
    } finally {
      await browser.close();
      writeFileSync(CACHE, JSON.stringify(next, null, 1) + "\n");
    }
  } else writeFileSync(CACHE, JSON.stringify(next, null, 1) + "\n");
}

function run(label, cmd, argv, env) {
  const res = spawnSync(cmd, argv, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1", ...env } });
  if (res.error) throw new Error(`${label}: could not start: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`${label}: exited ${res.status}`);
}

async function main() {
  const a = args(process.argv.slice(2));
  const dir = resolve(ROOT, a.recipes);
  if (!existsSync(dir)) throw new RenderError(2, `recipes dir not found: ${dir}`);
  if (a.render) await renderAll(dir, a.browser);
  run("astro build", process.execPath, [join(ROOT, "node_modules", "astro", "bin", "astro.mjs"), "build"], { RECIPES_DIR: a.recipes });
  run("pagefind", process.execPath, [join(ROOT, "node_modules", "pagefind", "lib", "runner", "bin.cjs"), "--site", "dist"]);
}

main().catch((e) => {
  console.error(`build: ${e.message}`);
  process.exit(e instanceof RenderError ? e.code : 1);
});
