// formats.mjs — one exported record as Markdown and as Cooklang. Pure functions.

import { fractions, groups, containsText, NOTICE, SITE } from "./recipe-view.mjs";

/** Backslash-escape Markdown punctuation so recipe text never turns into markup. */
export function mdEsc(s) {
  return fractions(String(s ?? "")).replace(/([\\`*_[\]<>#|])/g, "\\$1");
}

function statLines(r) {
  const out = [];
  if (r.serves) out.push(`- Serves: ${r.serves}`);
  else if (r.yield) out.push(`- Makes: ${mdEsc(r.yield)}`);
  if (r.total_text) out.push(`- Total time: ${mdEsc(r.total_text)}`);
  if (r.cook_card?.gear) out.push(`- You'll need: ${mdEsc(r.cook_card.gear.split(/\s*\+\s*/).join(", "))}`);
  return out;
}

/** `level` is the heading level of the recipe title; sections and groups sit below it. */
export function markdown(r, level = 1) {
  const h = (n) => "#".repeat(level + n) + " ";
  const L = [`${h(0)}${mdEsc(r.name)}`, ""];
  if (r.description) L.push(mdEsc(r.description), "");
  const st = statLines(r);
  if (st.length) L.push(...st, "");
  L.push(`${h(1)}Ingredients`, "");
  for (const g of groups(r)) {
    if (g.name) L.push(`${h(2)}${mdEsc(g.name)}`, "");
    for (const i of g.items) L.push(`- ${mdEsc(i.display)}`);
    L.push("");
  }
  L.push(`${h(1)}Method`, "");
  (r.instructions ?? []).forEach((s, n) => L.push(`${n + 1}. ${mdEsc(s.text)}`));
  L.push("");
  if (r.tips?.length) L.push(`${h(1)}Tips`, "", ...r.tips.map((t) => `- ${mdEsc(t)}`), "");
  if (r.variations?.length) L.push(`${h(1)}Variations`, "", ...r.variations.map((t) => `- ${mdEsc(t)}`), "");
  L.push(mdEsc(containsText(r)));
  if (r.safety?.length) L.push("", mdEsc(r.safety.join(" ")));
  const src = (r.provenance?.source_urls ?? [])[0];
  if (r.credit_line) L.push("", `${mdEsc(r.credit_line)}${src ? ` (<${src}>)` : ""}.`);
  L.push("", `Text ${r.license}. <${r.url}>`, "", mdEsc(NOTICE), "");
  return L.join("\n");
}

// ------------------------------------------------------------------ Cooklang
// https://cooklang.org/docs/spec/ — ingredients are listed as their own steps under an
// "Ingredients" section, because the method text is prose, not marked-up Cooklang.

const cookName = (s) => String(s).replace(/[@#~{}%\[\]]/g, "").replace(/\s+/g, " ").trim();
const cookText = (s) => fractions(String(s)).replace(/--/g, "–").replace(/\[-/g, "[ -").replace(/[@#~]/g, (c) => ({ "@": "at", "#": "no.", "~": "about " })[c]);
const yamlStr = (s) => JSON.stringify(String(s));

function cookQty(i) {
  if (i.scalable && typeof i.qty_num === "number") {
    const unit = i.qty_unit && i.qty_unit !== "count" ? `%${cookName(i.qty_unit)}` : "";
    return `${Number(i.qty_num.toFixed(3))}${unit}`;
  }
  return i.qty ? `=${cookName(fractions(i.qty))}` : "";
}

export function cooklang(r) {
  const L = ["---", `title: ${yamlStr(r.name)}`];
  if (r.description) L.push(`description: ${yamlStr(fractions(r.description))}`);
  if (r.serves) L.push(`servings: ${Number(r.serves)}`);
  if (r.timing?.total_time_min) L.push(`time: ${Number(r.timing.total_time_min)} minutes`);
  if (r.cuisine) L.push(`cuisine: ${yamlStr(r.cuisine)}`);
  L.push(`source: ${yamlStr(r.url)}`, `license: ${yamlStr(r.license)}`);
  if (r.credit_line) L.push(`credit: ${yamlStr(r.credit_line)}`);
  L.push("---", "", "= Ingredients", "");
  for (const i of r.ingredients ?? []) {
    const note = [i.prep, i.optional ? "optional" : ""].filter(Boolean).map(cookText).join(", ");
    L.push(`@${cookName(i.item)}{${cookQty(i)}}${note ? `(${note.replace(/[()]/g, "")})` : ""}`, "");
  }
  L.push("= Method", "");
  for (const s of r.instructions ?? []) L.push(cookText(s.text), "");
  L.push(`-- ${cookText(containsText(r))}`);
  if (r.safety?.length) L.push(`-- ${cookText(r.safety.join(" "))}`);
  L.push(`-- ${SITE.url.replace("https://", "")} · Text ${r.license}`, "");
  return L.join("\n");
}
