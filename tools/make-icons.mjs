// make-icons.mjs — render the site's home-screen icons and its default share image into public/.
// Run by hand when the mark changes; the PNGs are committed.
//   node tools/make-icons.mjs [--browser <path>]
//
// ROUTE            | WHAT CAN FAIL                  | HANDLED? | USER SEES
// launch browser   | no Edge/Chrome                 | Y        | exit 3, names the channel
// render a page    | network request, font timeout  | Y        | exit 4, names the file
// write file       | disk error                     | Y        | exit 1 with the path
import { writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, lockedPage, setHtml, stripPng, RenderError } from "./render.mjs";
import { fontFaceCss } from "./fonts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public");
const ACCENT = "#6b2a1a";
const GROUND = "#faf6f2";
// The same fork-and-knife mark as public/favicon.svg, on a 32-unit grid.
const GLYPH = `<path d="M9 8v7a3 3 0 0 0 2 2.8V25h2v-7.2A3 3 0 0 0 15 15V8h-1.5v6h-1V8h-1v6h-1V8zm11 0c-2 0-3.5 2.5-3.5 6 0 2 1 3.3 2.5 3.8V25h2V8z" fill="${GROUND}"/>`;

// The glyph's own box on that grid: x 9 to 22, y 8 to 25.
const BOX = { x: 9, y: 8, w: 13, h: 17 };

/** A square icon: full-bleed tile (phones round the corners), mark centred at `frac` of the side tall. */
const icon = (size, frac) => {
  const s = (32 * frac) / BOX.h;
  const tx = 16 - (BOX.x + BOX.w / 2) * s;
  const ty = 16 - (BOX.y + BOX.h / 2) * s;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
<rect width="32" height="32" fill="${ACCENT}"/><g transform="translate(${tx} ${ty}) scale(${s})">${GLYPH}</g></svg>`;
};

const og = `<div class="og">
<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="6" fill="${ACCENT}"/>${GLYPH}</svg>
<div><h1>Recipes</h1><p class="by">from Keith Crawford's kitchen</p>
<p class="what">Search, cook, print and share. Every recipe on two pages or fewer.</p>
<p class="url">recipes.keithcrawford.me</p></div></div>`;
const ogCss = `body{margin:0}.og{box-sizing:border-box;width:1200px;height:630px;padding:0 96px;display:flex;align-items:center;gap:64px;background:${GROUND};border-bottom:18px solid ${ACCENT}}
.mark{width:260px;height:260px;flex:none}h1{font:600 120px/1 "Source Serif 4",serif;color:${ACCENT};margin:0 0 14px}
.by{font:400 italic 40px/1.2 "Source Serif 4",serif;color:#5a4a40;margin:0 0 36px}.what{font:400 30px/1.35 Inter,sans-serif;color:#2b211c;margin:0 0 18px;max-width:640px}
.url{font:600 26px/1 Inter,sans-serif;color:${ACCENT};margin:0;letter-spacing:.01em}`;

const page = (body, css = "") => `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaceCss(ROOT)}
html,body{margin:0;padding:0}svg{display:block}${css}</style></head><body>${body}</body></html>`;

const JOBS = [
  ["apple-touch-icon.png", 180, 180, page(icon(180, 0.6))],
  ["icon-192.png", 192, 192, page(icon(192, 0.6))],
  ["icon-512.png", 512, 512, page(icon(512, 0.6))],
  // Maskable: Android may crop to a circle; keep the mark inside the 80% safe zone.
  ["icon-maskable-512.png", 512, 512, page(icon(512, 0.46))],
  ["og.png", 1200, 630, page(og, ogCss)],
];

async function main() {
  const i = process.argv.indexOf("--browser");
  const browser = await launch(i > 0 ? process.argv[i + 1] : undefined);
  try {
    for (const [name, w, h, html] of JOBS) {
      const { ctx, page: p, blocked } = await lockedPage(browser, w, h);
      try {
        await setHtml(p, html, blocked, name);
        const png = stripPng(await p.screenshot({ type: "png", clip: { x: 0, y: 0, width: w, height: h } }));
        const file = join(OUT, name);
        try {
          writeFileSync(file, png);
        } catch (e) {
          throw new RenderError(1, `cannot write ${file}: ${e.code ?? e.message}`);
        }
        console.log(`${name} ${w}x${h} ${png.length} bytes`);
      } finally {
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(`make-icons: ${e.message}`);
  process.exit(e instanceof RenderError ? e.code : 1);
});
