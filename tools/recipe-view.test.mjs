import { test } from "node:test";
import assert from "node:assert/strict";
import { fractions, esc, groups, shareText, pageHtml } from "../src/lib/recipe-view.mjs";
import { stripPng } from "./render.mjs";

const r = {
  name: "Test <Stew>",
  slug: "test-stew",
  url: "https://recipes.keithcrawford.me/recipes/test-stew/",
  description: "A stew for the test.",
  serves: 4,
  total_text: "45 min",
  license: "CC BY-SA 4.0",
  credit_line: "Adapted from Example Kitchen",
  contains: ["milk"],
  provenance: { source_urls: ["https://example.com/stew"] },
  ingredients: [
    { item: "butter", qty: "1 1/2 tbsp", group: "Base", display: "1 1/2 tbsp butter" },
    { item: "onion", qty: "1", group: "Base", display: "1 onion, diced" },
    { item: "stock", qty: "3 cups", group: "Liquid", display: "3 cups stock" },
  ],
  instructions: [{ step: 1, text: "Melt the butter over medium heat, about 2 minutes." }, { step: 2, text: "Bake at 350°F (175°C) for 30 min." }],
};

test("fractions turn into glyphs and leave dimensions alone", () => {
  assert.equal(fractions("1 1/2 cups and 1/4 tsp in a 13x9 dish on 12/06"), "1½ cups and ¼ tsp in a 13x9 dish on 12/06");
});

test("escaping covers markup", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

test("groups keep first-appearance order", () => {
  assert.deepEqual(groups(r).map((g) => [g.name, g.items.length]), [["Base", 2], ["Liquid", 1]]);
});

test("share text carries the contains line, credit, license and link", () => {
  const t = shareText(r);
  assert.match(t, /^Test <Stew>\nServes 4 · Total 45 min/);
  assert.match(t, /- 1½ tbsp butter/);
  assert.match(t, /Contains: milk\./);
  assert.match(t, /Adapted from Example Kitchen \(https:\/\/example\.com\/stew\)/);
  assert.match(t, /Text CC BY-SA 4\.0\. https:\/\/recipes\.keithcrawford\.me\/recipes\/test-stew\//);
});

test("page escapes the recipe name and makes no external references", () => {
  const html = pageHtml(r, "");
  assert.ok(html.includes("<h1>Test &lt;Stew&gt;</h1>"));
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.every((u) => u.startsWith("https://example.com/") || u.startsWith("https://recipes.keithcrawford.me/")), refs.join(" "));
  assert.ok(!/<script|<link|<img/.test(html));
});

test("stripPng drops text and time chunks", () => {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
  };
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, chunk("IHDR", Buffer.alloc(13)), chunk("tEXt", Buffer.from("Author\0me")), chunk("tIME", Buffer.alloc(7)), chunk("IDAT", Buffer.alloc(3)), chunk("IEND", Buffer.alloc(0))]);
  const out = stripPng(png);
  assert.ok(!out.includes(Buffer.from("tEXt")) && !out.includes(Buffer.from("tIME")));
  assert.ok(out.includes(Buffer.from("IDAT")));
});
