// fonts.mjs — the site's two typefaces as @font-face rules with data: URIs, for the renderer.
// The renderer blocks every network request, so fonts travel inside the CSS. Same files the
// site serves (the @fontsource latin subset), so the page, PDF and cards set type the same way.

import { readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const FACES = [
  ["Source Serif 4", "source-serif-4", 400, "normal"],
  ["Source Serif 4", "source-serif-4", 400, "italic"],
  ["Source Serif 4", "source-serif-4", 600, "normal"],
  ["Inter", "inter", 400, "normal"],
  ["Inter", "inter", 600, "normal"],
  ["Inter", "inter", 700, "normal"],
];

/** Raises with the missing path when a font file is absent (fonts not installed). */
export function fontFaceCss(root = ROOT) {
  return FACES.map(([family, pkg, weight, style]) => {
    const file = join(root, "node_modules", "@fontsource", pkg, "files", `${pkg}-latin-${weight}-${style}.woff2`);
    let data;
    try {
      data = readFileSync(file).toString("base64");
    } catch (e) {
      throw new Error(`font file missing: ${file} (${e.code}); run pnpm install`);
    }
    return `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
  }).join("\n");
}
