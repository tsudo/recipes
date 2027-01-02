// The privacy page promises that the words typed into the search stay in the browser. A browser sends
// what stands after a ? in an address, and the named boxes of a form; it never sends what is after a #.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the search box has no name, so the form cannot send the words", () => {
  const box = read("src/pages/index.astro").match(/<input id="q"[^>]*>/)?.[0];
  assert.ok(box, "no search box found");
  assert.doesNotMatch(box, /\sname=/);
});

test("the search is written into the address only after a #", () => {
  const js = read("public/js/search.js");
  const writes = js.match(/(?:history\.(?:replace|push)State|location\.(?:assign|replace))\([^\n]*|location(?:\.\w+)?\s*=[^=][^\n]*/g);
  assert.deepEqual(writes, ['history.replaceState(null, "", location.pathname + (s ? `#${s}` : ""));']);
});
