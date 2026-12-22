// make-icons.mjs — render the site's icons and its default share image into public/ from assets/icon-master.png.
// Run by hand when the mark changes; the PNGs are committed.
//   node tools/make-icons.mjs [--browser <path>]
//
// ROUTE            | WHAT CAN FAIL                  | HANDLED? | USER SEES
// launch browser   | no Edge/Chrome                 | Y        | exit 3, names the channel
// render a page    | network request, font timeout  | Y        | exit 4, names the file
// write file       | disk error                     | Y        | exit 1 with the path
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, lockedPage, setHtml, stripPng, RenderError } from "./render.mjs";
import { fontFaceCss } from "./fonts.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public");
const ACCENT = "#6b2a1a";
const GROUND = "#faf6f2";
// The site mark: a full-bleed square (phones round the corners themselves). Made from the
// owner's KC chef-hat artwork, 2026-12-22, with its baked-in corners filled to match its edges.
const MASTER = join(ROOT, "assets", "icon-master.png");
let master;
try {
  master = `data:image/png;base64,${readFileSync(MASTER).toString("base64")}`;
} catch (e) {
  console.error(`make-icons: cannot read ${MASTER} (${e.code ?? e.message})`);
  process.exit(2);
}
// The artwork's own edge colours, for the maskable icon's wider background.
const EDGE = "linear-gradient(180deg,#fca712 0%,#e9861a 55%,#d56716 100%)";

const icon = `<img class="i" src="${master}" alt="">`;
const iconCss = `.i{width:100vw;height:100vh;display:block}`;
// Maskable: Android may crop to a circle, so the artwork shrinks into the 80% safe zone and
// fades out at its square edge onto a matching background.
const maskable = `<div class="m"><img src="${master}" alt=""></div>`;
const maskableCss = `.m{width:100vw;height:100vh;background:${EDGE};display:grid;place-items:center}
.m img{width:78%;height:78%;-webkit-mask-image:radial-gradient(closest-side,#000 92%,transparent 100%);mask-image:radial-gradient(closest-side,#000 92%,transparent 100%)}`;

const og = `<div class="og">
<img class="mark" src="${master}" alt="">
<div><h1>Recipes</h1><p class="by">from Keith Crawford's kitchen</p>
<p class="what">Search, cook, print and share. Every recipe on two pages or fewer.</p>
<p class="url">recipes.keithcrawford.me</p></div></div>`;
const ogCss = `body{margin:0}.og{box-sizing:border-box;width:1200px;height:630px;padding:0 96px;display:flex;align-items:center;gap:64px;background:${GROUND};border-bottom:18px solid ${ACCENT}}
.mark{width:280px;height:280px;flex:none;border-radius:22%}h1{font:600 120px/1 "Source Serif 4",serif;color:${ACCENT};margin:0 0 14px}
.by{font:400 italic 40px/1.2 "Source Serif 4",serif;color:#5a4a40;margin:0 0 36px}.what{font:400 30px/1.35 Inter,sans-serif;color:#2b211c;margin:0 0 18px;max-width:640px}
.url{font:600 26px/1 Inter,sans-serif;color:${ACCENT};margin:0;letter-spacing:.01em}`;

const page = (body, css = "") => `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaceCss(ROOT)}
html,body{margin:0;padding:0}img{display:block}${css}</style></head><body>${body}</body></html>`;

const JOBS = [
  ["favicon-32.png", 32, 32, page(icon, iconCss)],
  ["apple-touch-icon.png", 180, 180, page(icon, iconCss)],
  ["icon-192.png", 192, 192, page(icon, iconCss)],
  ["icon-512.png", 512, 512, page(icon, iconCss)],
  ["icon-maskable-512.png", 512, 512, page(maskable, maskableCss)],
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
