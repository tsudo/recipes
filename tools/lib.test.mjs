// Small pure helpers: card file ownership, license mapping, entity decoding, hit paths.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cardSlug } from "./render.mjs";
import { decodeEntities, hits } from "./household-check.mjs";
import { digest } from "./keyed-norm.mjs";
import { licenseUrl } from "../src/lib/jsonld.mjs";
import { newestFirst } from "../src/lib/feeds.mjs";

test("cardSlug matches only <slug>-card-<n>.png", () => {
  assert.equal(cardSlug("pie-card-1.png"), "pie");
  assert.equal(cardSlug("pie-crust-card-12.png"), "pie-crust");
  assert.equal(cardSlug("pie-card-x.png"), null);
  assert.equal(cardSlug("pie-card-1.png.bak"), null);
  assert.equal(cardSlug("pie.pdf"), null);
});

test("licenseUrl maps the schema's licenses and refuses anything else", () => {
  assert.match(licenseUrl("CC BY-SA 4.0"), /by-sa\/4\.0/);
  assert.match(licenseUrl("Public domain"), /publicdomain/);
  assert.throws(() => licenseUrl("All rights reserved"));
  assert.throws(() => licenseUrl(undefined));
});

test("decodeEntities turns character references back into text", () => {
  assert.equal(decodeEntities("Keith&#39;s &amp; Co &#x2019;&rsquo;|&unknown;|&#0;"), "Keith's & Co ’’| | ");
});

test("decodeEntities reads known names without the semicolon, as browsers do", () => {
  assert.equal(decodeEntities("a&nbspb&ampc&#66d"), `a${decodeEntities("&nbsp;")}b&cBd`);
  assert.equal(decodeEntities("x&unknown y"), "x&unknown y");
});

test("hit paths show schema field names and indexes, never other keys", () => {
  const key = "0123456789abcdef".repeat(4);
  const set = new Set([digest(key, "zebulon")]);
  assert.deepEqual(hits({ tips: ["fine", "ask Zebulon"] }, key, set), ["tips[1]"]);
  assert.deepEqual(hits({ zebulon: "x" }, key, set), ["{key}"]);
  assert.deepEqual(hits({ timing: { zebulon: { quarry: "Zebulon" } } }, key, set), ["timing.{key}", "timing.{key}.{key}"]);
  for (const p of hits({ secretfamilykey: { other: "Zebulon" } }, key, set)) assert.ok(!/secretfamilykey|other/.test(p), p);
});

test("newestFirst goes by the created date, then name, and ignores a later update", () => {
  const r = (name, created, updated) => ({ name, provenance: { created, updated } });
  const list = [r("Apple pie", "2026-01-01", "2026-12-06"), r("Stew", "2026-12-05", "2026-12-06"), r("Beans", "2026-12-05")];
  assert.deepEqual(newestFirst(list).map((x) => x.name), ["Beans", "Stew", "Apple pie"]);
  assert.equal(list[0].name, "Apple pie");
});
