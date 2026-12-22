#!/usr/bin/env node
// render.mjs — render one public recipe export to its share outputs (ADR-0037).
//
//   node tools/render.mjs <recipe.json> --out <dir> [--browser <path>]
//
// Writes <slug>.html, <slug>.pdf (US Letter, 2 pages max), <slug>-card-1.png ... (1080x1350),
// <slug>-og.png (1200x630) and <slug>.txt. Everything is rendered in a temp dir first; any
// failure writes nothing and exits non-zero.
//
// Drives the system browser through playwright-core: Edge on Windows, Chrome elsewhere,
// or --browser / RECIPES_BROWSER. No browser is downloaded. Every page request that is
// not inline content is aborted, and any aborted request fails the run, checked after each
// output is produced. Browser-level traffic (updates, telemetry) is outside page routing.
//
// Error and rescue map:
//   read export        | missing / bad JSON        | exit 2, names the file
//   launch browser     | not found / timeout       | exit 3, names the channel or path tried
//   external request   | template asks the network | exit 4, lists the URLs
//   PDF fit            | more than 2 pages         | exit 5, names the recipe and page count
//   card fit           | overflow at the floor     | exit 5, names the card and block
//   write              | rename or write fails     | exit 2, temp dir removed; stale cards kept until new ones land

import { readFileSync, mkdtempSync, writeFileSync, renameSync, rmSync, mkdirSync, readdirSync, lstatSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";
import { pageHtml, ingredientsCardHtml, stepsCardHtml, ogHtml, shareText, SITE } from "../src/lib/recipe-view.mjs";
import { fontFaceCss } from "./fonts.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CSS = fontFaceCss(ROOT) + "\n" + readFileSync(join(ROOT, "src", "styles", "recipe.css"), "utf8");
const MAX_PDF_PAGES = 2;
const CARD_FS_START = 30;
const CARD_FS_FLOOR = 22;
const MAX_STEP_CARDS = 3;

export class RenderError extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}

function args(argv) {
  const a = { input: null, out: null, browser: process.env.RECIPES_BROWSER || null };
  for (let i = 0; i < argv.length; i++) {
    const value = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new RenderError(2, `${argv[i]} needs a value`);
      return argv[++i];
    };
    if (argv[i] === "--out") a.out = value();
    else if (argv[i] === "--browser") a.browser = value();
    else if (argv[i].startsWith("--")) throw new RenderError(2, `unknown option ${argv[i]}`);
    else if (!a.input) a.input = argv[i];
    else throw new RenderError(2, `unexpected argument ${argv[i]}`);
  }
  if (!a.input || !a.out) throw new RenderError(2, "usage: render.mjs <recipe.json> --out <dir> [--browser <path>]");
  return a;
}

export async function launch(browserPath) {
  const opts = browserPath
    ? { executablePath: browserPath }
    : { channel: process.platform === "win32" ? "msedge" : "chrome" };
  try {
    return await chromium.launch({ ...opts, headless: true, timeout: 30000 });
  } catch (e) {
    throw new RenderError(3, `browser launch failed (${browserPath ?? opts.channel}): ${e.message.split("\n")[0]}`);
  }
}

/** A page that refuses every network request and records what was asked for. */
export async function lockedPage(browser, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, javaScriptEnabled: true, serviceWorkers: "block" });
  const blocked = [];
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith("data:") || u === "about:blank") return route.continue();
    blocked.push(u);
    return route.abort("blockedbyclient");
  });
  // WebSockets bypass route(): close and count them too.
  await ctx.routeWebSocket(/.*/, (ws) => {
    blocked.push(ws.url());
    ws.close();
  });
  const page = await ctx.newPage();
  // file:// is refused by the browser itself and never reaches the route above: count it too.
  page.on("requestfailed", (req) => {
    const u = req.url();
    if (!u.startsWith("data:") && !blocked.includes(u)) blocked.push(u);
  });
  return { ctx, page, blocked };
}

function assertNoRequests(blocked, what) {
  if (blocked.length) throw new RenderError(4, `${what}: blocked external requests: ${blocked.join(", ")}`);
}

export async function setHtml(page, html, blocked, what) {
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  assertNoRequests(blocked, what);
}

/** Shrink the card font until every [data-fit-block] fits; returns null when it fits, else the block name. */
async function fitCard(page) {
  return page.evaluate(
    ({ start, floor }) => {
      const card = document.querySelector("[data-fit=card]");
      const blocks = [...document.querySelectorAll("[data-fit-block]")];
      const over = () =>
        blocks.find((b) => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) ||
        (card.scrollHeight > card.clientHeight + 1 ? card : null);
      for (let fs = start; fs >= floor; fs -= 1) {
        card.style.setProperty("--fs", fs + "px");
        if (!over()) return null;
      }
      const o = over();
      return o.getAttribute("data-fit-block") || "card";
    },
    { start: CARD_FS_START, floor: CARD_FS_FLOOR },
  );
}

async function fitOg(page) {
  return page.evaluate(() => {
    const og = document.querySelector(".og");
    const h1 = og.querySelector("h1");
    for (let px = 76; px >= 48; px -= 4) {
      h1.style.fontSize = px + "px";
      if (og.scrollHeight <= og.clientHeight + 1) return null;
    }
    const p = og.querySelector("p");
    if (p) p.remove();
    return og.scrollHeight <= og.clientHeight + 1 ? null : "title";
  });
}

/** Drop every ancillary PNG chunk except transparency and colour space. */
export function stripPng(buf) {
  const keep = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "sRGB", "gAMA", "cHRM"]);
  const out = [buf.subarray(0, 8)];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const end = off + 12 + len;
    if (keep.has(type)) out.push(buf.subarray(off, end));
    off = end;
  }
  return Buffer.concat(out);
}

async function shot(browser, html, w, h, what, fitter) {
  const { ctx, page, blocked } = await lockedPage(browser, w, h);
  try {
    await setHtml(page, html, blocked, what);
    const bad = await fitter(page);
    if (bad) return { overflow: bad };
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: w, height: h }, type: "png" });
    assertNoRequests(blocked, what);
    return { png: stripPng(png) };
  } finally {
    await ctx.close();
  }
}

/** Split steps into n runs of roughly equal text length. */
function chunks(steps, n) {
  const total = steps.reduce((s, x) => s + x.text.length, 0);
  const out = [];
  let from = 1, acc = 0;
  steps.forEach((s, i) => {
    acc += s.text.length;
    const boundary = (total * (out.length + 1)) / n;
    if (out.length < n - 1 && acc >= boundary && i < steps.length - 1) {
      out.push([from, i + 1]);
      from = i + 2;
    }
  });
  out.push([from, steps.length]);
  return out;
}

export async function render(recipe, browser) {
  const slug = recipe.slug;
  const files = {};

  // Page and PDF
  const page = pageHtml(recipe, CSS);
  files[`${slug}.html`] = page;
  {
    const { ctx, page: p, blocked } = await lockedPage(browser, 816, 1056);
    try {
      await setHtml(p, page, blocked, "page");
      await p.emulateMedia({ media: "print" });
      const raw = await p.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: false });
      assertNoRequests(blocked, "page");
      const doc = await PDFDocument.load(raw, { updateMetadata: false });
      const n = doc.getPageCount();
      if (n > MAX_PDF_PAGES) throw new RenderError(5, `${slug}: PDF is ${n} pages; the limit is ${MAX_PDF_PAGES}`);
      doc.setTitle(recipe.name);
      doc.setAuthor(SITE.url.replace("https://", ""));
      doc.setSubject(recipe.description ?? recipe.name);
      doc.setCreator(SITE.url.replace("https://", ""));
      doc.setProducer(SITE.url.replace("https://", ""));
      doc.setKeywords([]);
      const when = new Date(`${recipe.provenance?.updated ?? recipe.provenance?.created ?? "2026-01-01"}T00:00:00Z`);
      doc.setCreationDate(when);
      doc.setModificationDate(when);
      files[`${slug}.pdf`] = Buffer.from(await doc.save());
      files._pdfPages = n;
    } finally {
      await ctx.close();
    }
  }

  // Card 1: ingredients
  const c1 = await shot(browser, ingredientsCardHtml(recipe, CSS), 1080, 1350, "card 1", fitCard);
  if (c1.overflow) throw new RenderError(5, `${slug}: card 1 overflows at ${CARD_FS_FLOOR}px (block: ${c1.overflow})`);
  files[`${slug}-card-1.png`] = c1.png;

  // Cards 2..n: steps, split only when one card cannot hold them at the floor size
  const steps = recipe.instructions ?? [];
  let done = false, lastOverflow = null;
  for (let n = 1; n <= MAX_STEP_CARDS && !done; n++) {
    const parts = chunks(steps, n);
    const pngs = [];
    for (const [i, [from, to]] of parts.entries()) {
      const r = await shot(browser, stepsCardHtml(recipe, CSS, from, to, i + 1, parts.length), 1080, 1350, `steps card ${i + 1}`, fitCard);
      if (r.overflow) {
        lastOverflow = r.overflow;
        break;
      }
      pngs.push(r.png);
    }
    if (pngs.length === parts.length) {
      pngs.forEach((png, i) => (files[`${slug}-card-${i + 2}.png`] = png));
      files._stepCards = parts.length;
      done = true;
    }
  }
  if (!done) throw new RenderError(5, `${slug}: steps do not fit on ${MAX_STEP_CARDS} cards at ${CARD_FS_FLOOR}px (block: ${lastOverflow})`);

  // Link preview
  const og = await shot(browser, ogHtml(recipe, CSS), 1200, 630, "og", fitOg);
  if (og.overflow) throw new RenderError(5, `${slug}: link preview overflows (block: ${og.overflow})`);
  files[`${slug}-og.png`] = og.png;

  files[`${slug}.txt`] = shareText(recipe);
  return files;
}

function refuseLink(dir) {
  if (existsSync(dir) && lstatSync(dir).isSymbolicLink()) throw new RenderError(2, `${dir} is a link; refusing to write into it`);
}

/** The slug a card file belongs to ("<slug>-card-<n>.png"), or null. Exact, so slug "pie" never claims "pie-crust-card-1.png". */
export function cardSlug(name) {
  const m = /^(.+)-card-(\d+)\.png$/.exec(name);
  return m ? m[1] : null;
}

export function writeOut(outDir, slug, files) {
  outDir = resolve(outDir);
  refuseLink(outDir);
  mkdirSync(outDir, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "recipe-render-"));
  try {
    const names = Object.keys(files).filter((k) => !k.startsWith("_"));
    for (const k of names) writeFileSync(join(tmp, k), files[k]);
    for (const k of names) {
      const dest = join(outDir, k);
      refuseLink(dest);
      try {
        renameSync(join(tmp, k), dest);
      } catch (e) {
        if (e.code !== "EXDEV") throw new RenderError(2, `cannot write ${dest}: ${e.code ?? e.message} (is it open in another program?)`);
        writeFileSync(dest, readFileSync(join(tmp, k)));
      }
    }
    // Only after the new set is in place: drop card files from an earlier run that this one did not make
    for (const old of readdirSync(outDir)) {
      if (cardSlug(old) === slug && !names.includes(old)) rmSync(join(outDir, old));
    }
    return names;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const a = args(process.argv.slice(2));
  let recipe;
  try {
    recipe = JSON.parse(readFileSync(a.input, "utf8"));
  } catch (e) {
    throw new RenderError(2, `cannot read export ${a.input}: ${e.message}`);
  }
  if (!recipe.slug || !recipe.name || !recipe.url) throw new RenderError(2, `${a.input} is not a public export record (slug, name, url)`);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(recipe.slug)) throw new RenderError(2, `slug must be lowercase kebab-case`);
  const browser = await launch(a.browser);
  try {
    const files = await render(recipe, browser);
    let names;
    try {
      names = writeOut(a.out, recipe.slug, files);
    } catch (e) {
      throw e instanceof RenderError ? e : new RenderError(2, `write failed: ${e.message}`);
    }
    console.log(JSON.stringify({ slug: recipe.slug, pdf_pages: files._pdfPages, step_cards: files._stepCards, files: names }));
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`render: ${e.message}`);
    process.exit(e instanceof RenderError ? e.code : 1);
  });
}
