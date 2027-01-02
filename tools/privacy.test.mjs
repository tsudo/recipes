// The privacy page: its day, its links to the form, and the way to it from every page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasDay, privacyPage } from "../src/lib/privacy.mjs";
import text from "../src/privacy-text.js";

test("the day the privacy page goes live is filled in", () => assert.ok(hasDay(text), "src/privacy-text.js still has no day"));

test("each link to the form says which site somebody came from, and no mark of the text is left over", () => {
  const { lead, html } = privacyPage(text, "recipes");
  assert.equal(html.match(/href="https:\/\/tally\.so\/r\/7Rda66\?source=recipes"/g).length, 3);
  assert.doesNotMatch(lead + html.replace(/<[^>]+>/g, ""), /\*\*|\]\(|["']|undefined/);
});

test("the footer of every page leads to it", () => {
  assert.match(readFileSync(new URL("../src/components/Footer.astro", import.meta.url), "utf8"), /href="\/privacy\/">Privacy</);
});
