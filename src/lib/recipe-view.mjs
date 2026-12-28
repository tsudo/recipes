// recipe-view.mjs — the one template (ADR-0037). Every output reads a public export record
// (scripts/export-public.py) and nothing else: the page, print/PDF, share cards, the link
// preview and the share text. Pure functions, no I/O, so the Astro site can import them too.

export const SITE = { name: "Recipes", url: "https://recipes.keithcrawford.me", owner: "Keith Crawford" };

/** The site's mark on a 64 by 64 grid (brand/small.svg), for the page header and the link preview. */
export const MARK =
  '<rect width="64" height="64" fill="#A8321A"/><g transform="translate(0 2)"><g fill="#fff"><circle cx="18.5" cy="24" r="10.5"/><circle cx="32" cy="20" r="12"/><circle cx="45.5" cy="24" r="10.5"/><path d="M16 24H48V40H16Z"/></g><path d="M24 32H28V40H24ZM36 32H40V40H36Z" fill="#A8321A"/><rect x="16" y="44" width="32" height="8" rx="2" fill="#FFB31F"/></g>';

const FRAC = { "1/2": "½", "1/4": "¼", "3/4": "¾", "1/3": "⅓", "2/3": "⅔", "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞" };
const FRAC_KEYS = Object.keys(FRAC).map((k) => k.replace("/", "\\/")).join("|");

/** "1 1/2 cups" -> "1½ cups", "1/4 cup" -> "¼ cup". Leaves 13x9 and dates alone. */
export function fractions(s) {
  if (!s) return "";
  return String(s)
    .replace(new RegExp(`(?<![\\d/])(\\d+) (${FRAC_KEYS})(?![\\d/])`, "g"), (_, w, f) => w + FRAC[f])
    .replace(new RegExp(`(?<![\\d/])(${FRAC_KEYS})(?![\\d/])`, "g"), (f) => FRAC[f]);
}

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Escaped text with fraction glyphs; temperatures and times emphasised. */
function rich(s) {
  return esc(fractions(s))
    .replace(/(\d{2,3}°F \(\d{2,3}°C\))/g, '<b class="k">$1</b>')
    .replace(/\b(about )?(\d+(?:[–-]\d+)? (?:minutes?|min|hours?|hr|seconds?|sec))\b/g, (m, a, t) => `${a ?? ""}<b class="k">${t}</b>`);
}

export function groups(recipe) {
  const out = [];
  for (const ing of recipe.ingredients ?? []) {
    const name = ing.group ?? "";
    let g = out.find((x) => x.name === name);
    if (!g) out.push((g = { name, items: [] }));
    g.items.push(ing);
  }
  return out;
}

function ovenText(r) {
  if (!r.cook_temp_f) return null;
  return `${r.cook_temp_f}°F (${Math.round(((r.cook_temp_f - 32) * 5) / 9 / 5) * 5}°C)`;
}

function stats(r) {
  const s = [];
  if (r.serves) s.push(["Serves", String(r.serves)]);
  else if (r.yield) s.push(["Makes", r.yield]);
  if (r.total_text) s.push(["Total", r.total_text]);
  const oven = ovenText(r);
  if (oven && (r.equipment ?? []).includes("oven-standard")) s.push(["Oven", oven]);
  return s;
}

function gearText(r) {
  const g = r.cook_card?.gear;
  return g ? fractions(g.split(/\s*\+\s*/).join(", ")) : null;
}

function sourceLinks(r) {
  return (r.provenance?.source_urls ?? []).map((u) => {
    const label = u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");
    return `<a href="${esc(u)}">${esc(label)}</a>`;
  });
}

export function creditHtml(r) {
  const parts = [];
  if (r.credit_line) {
    const links = sourceLinks(r);
    parts.push(esc(r.credit_line) + (links.length ? ` (${links[0]})` : "") + ".");
  }
  parts.push(`Text ${esc(r.license)}. <a href="${esc(r.url)}">${esc(r.url.replace(/^https:\/\//, "").replace(/\/$/, ""))}</a>`);
  return parts.join(" ");
}

/** Site-wide notice (ADR-0037 rule 8); per-recipe temperatures come from the export's `safety`. */
export const NOTICE =
  "Ingredients and labels vary: check them for allergens. The Contains line covers the nine major allergens in the ingredients as written. Not medical or nutrition advice.";

export function containsText(r) {
  return r.contains?.length ? `Contains: ${r.contains.join(", ")}.` : "Contains none of the nine major allergens as written.";
}

function shell({ title, css, body, lang = "en", width, height }) {
  const size = width ? `html,body{width:${width}px;height:${height}px;overflow:hidden}` : "";
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<title>${esc(title)}</title>
<style>${css}${size}</style>
</head>
<body>
${body}
</body>
</html>
`;
}

const GLYPH = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };
const LEAD = /^(\d+(?:\.\d+)?[½¼¾⅓⅔⅛⅜⅝⅞]?|[½¼¾⅓⅔⅛⅜⅝⅞])(?=\s|$)/;

/** "1½" -> 1.5; null when the text is not a plain number. */
export function leadValue(s) {
  const m = LEAD.exec(s ?? "");
  if (!m) return null;
  const t = m[1];
  const g = GLYPH[t.slice(-1)];
  if (g !== undefined) return (t.length > 1 ? Number(t.slice(0, -1)) : 0) + g;
  return Number(t);
}

/** One ingredient line. A scalable line wraps its leading quantity so the page scaler can change it. */
function ingredientHtml(i) {
  const text = fractions(i.display);
  if (i.scalable && typeof i.qty_num === "number") {
    const m = LEAD.exec(text);
    if (m && Math.abs(leadValue(text) - i.qty_num) < 0.01) {
      return `<li><span class="q" data-n="${i.qty_num}">${esc(m[1])}</span>${esc(text.slice(m[1].length))}</li>`;
    }
  }
  return `<li class="ns">${esc(text)}</li>`;
}

/**
 * The recipe article, shared by the site and the print page. `tools` is markup the site puts
 * after the header (buttons); the renderer passes nothing.
 */
export function articleHtml(r, { tools = "" } = {}) {
  const st = stats(r)
    .map(([l, n]) => `<div><span class="n">${esc(fractions(n))}</span><span class="l">${esc(l)}</span></div>`)
    .join("");
  const gear = gearText(r);
  const ing = groups(r)
    .map(
      (g) =>
        `<div class="grp">${g.name ? `<h3>${esc(g.name)}</h3>` : ""}<ul class="check">${g.items.map(ingredientHtml).join("")}</ul></div>`,
    )
    .join("");
  const steps = (r.instructions ?? []).map((s, n) => `<li id="step-${n + 1}">${rich(s.text)}</li>`).join("");
  const list = (title, xs) =>
    xs?.length ? `<section class="block"><h2>${title}</h2><ul class="dots">${xs.map((x) => `<li>${rich(x)}</li>`).join("")}</ul></section>` : "";
  return `<main class="wrap recipe" id="recipe"${r.serves ? ` data-serves="${Number(r.serves)}"` : ""}>
<header>
<h1>${esc(r.name)}</h1>
${r.description ? `<p class="lede">${esc(fractions(r.description))}</p>` : ""}
${st ? `<div class="stats" data-pagefind-ignore>${st}</div>` : ""}
${gear ? `<p class="gear" data-pagefind-ignore><span class="l">You'll need</span> ${esc(gear)}</p>` : ""}
</header>
${tools}
<section class="panel"><h2>Ingredients</h2><div class="ing">${ing}</div></section>
<section class="method"><h2>Method</h2><ol>${steps}</ol></section>
<div class="after">
${list("Tips", r.tips)}
${list("Variations", r.variations)}
</div>
<footer class="credit">
<p class="contains">${esc(containsText(r))}</p>
${r.safety?.length ? `<p class="safety">${esc(r.safety.join(" "))}</p>` : ""}
<p>${creditHtml(r)}</p>
<p class="notice" data-pagefind-ignore>${esc(NOTICE)}</p>
</footer>
</main>`;
}

/** The recipe page: screen first, prints to US Letter in two pages or fewer. */
export function pageHtml(r, css) {
  return shell({ title: r.name, css, body: articleHtml(r) });
}

/** Share card 1: title, stats and ingredients. */
export function ingredientsCardHtml(r, css) {
  const st = stats(r).map(([l, n]) => `<span><b>${esc(l)}</b> ${esc(fractions(n))}</span>`).join("");
  const ing = groups(r)
    .map((g) => `${g.name ? `<h3>${esc(g.name)}</h3>` : ""}<ul>${g.items.map((i) => `<li>${esc(fractions(i.display))}</li>`).join("")}</ul>`)
    .join("");
  const body = `<div class="card" data-fit="card">
<h1>${esc(r.name)}</h1>
<div class="meta">${st}</div>
<section class="fill ing2" data-fit-block="ingredients"><h2>Ingredients</h2>${ing}</section>
<div class="foot">${esc(r.credit_line ? r.credit_line + " · " : "")}${esc(SITE.url.replace("https://", ""))}</div>
</div>`;
  return shell({ title: `${r.name} — ingredients`, css, body, width: 1080, height: 1350 });
}

/** Share card 2..n: the steps from `from` to `to` (1-based, inclusive). */
export function stepsCardHtml(r, css, from, to, part, parts) {
  const steps = (r.instructions ?? []).slice(from - 1, to);
  const label = parts > 1 ? `Method · ${part} of ${parts}` : "Method";
  const body = `<div class="card" data-fit="card">
<div class="kicker">${esc(r.name)}</div>
<section class="fill" data-fit-block="steps ${from}-${to}"><h2>${esc(label)}</h2><ol start="${from}">${steps
    .map((s) => `<li>${rich(s.text)}</li>`)
    .join("")}</ol></section>
<div class="foot">${esc(containsText(r))} · ${esc(SITE.url.replace("https://", ""))}</div>
</div>`;
  return shell({ title: `${r.name} — method`, css, body, width: 1080, height: 1350 });
}

/** Link preview, 1200x630. */
export function ogHtml(r, css) {
  const st = stats(r).map(([l, n]) => `<span><b>${esc(l)}</b> ${esc(fractions(n))}</span>`).join("");
  const body = `<div class="og" data-fit="card">
<div class="site"><svg viewBox="0 0 64 64">${MARK}</svg><b>${esc(SITE.name)}</b><span>${esc(SITE.url.replace("https://", ""))}</span></div>
<h1 data-fit-block="title">${esc(r.name)}</h1>
${r.description ? `<p data-fit-block="description">${esc(fractions(r.description))}</p>` : ""}
<div class="meta">${st}</div>
</div>`;
  return shell({ title: r.name, css, body, width: 1200, height: 630 });
}

/** Plain-text share: the copy button and /recipes/<slug>.txt. */
export function shareText(r) {
  const lines = [r.name];
  const meta = stats(r).map(([l, n]) => `${l} ${fractions(n)}`);
  if (meta.length) lines.push(meta.join(" · "));
  if (r.description) lines.push("", fractions(r.description));
  lines.push("", "INGREDIENTS");
  for (const g of groups(r)) {
    if (g.name) lines.push("", g.name);
    for (const i of g.items) lines.push(`- ${fractions(i.display)}`);
  }
  lines.push("", "METHOD");
  (r.instructions ?? []).forEach((s, n) => lines.push(`${n + 1}. ${fractions(s.text)}`));
  if (r.tips?.length) lines.push("", "TIPS", ...r.tips.map((t) => `- ${fractions(t)}`));
  if (r.variations?.length) lines.push("", "VARIATIONS", ...r.variations.map((t) => `- ${fractions(t)}`));
  lines.push("", containsText(r));
  if (r.safety?.length) lines.push(r.safety.join(" "));
  if (r.credit_line) lines.push(r.credit_line + ((r.provenance?.source_urls ?? [])[0] ? ` (${r.provenance.source_urls[0]})` : ""));
  lines.push(`Text ${r.license}. ${r.url}`, "", NOTICE);
  return lines.join("\n") + "\n";
}
