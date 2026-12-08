// Parity between tools/keyed_norm.py and tools/keyed-norm.mjs, and the planted-record check:
// a term digested by the Python side is caught by the Node check, and neither the term nor the
// record's slug reaches the check's output. Uses a made-up term and a throwaway key; no real
// deny-list data.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { tokens, ngrams, digest } from "./keyed-norm.mjs";

const TOOLS = dirname(fileURLToPath(import.meta.url));
const PY = process.env.PYTHON ? [process.env.PYTHON] : process.platform === "win32" ? ["py", "-3.14"] : ["python3"];
const KEY = "0123456789abcdef".repeat(4);
const OTHER_KEY = "fedcba9876543210".repeat(4);
const TERM = "Zebulon Quarrystone";
const ZB = ["zebulon", "quarrystone"];

// Each obfuscated spelling of the term, and the index it sits at in FIXTURE.
const SPELLINGS = [
  "ZEBULON quarrystone",
  "Zeb​ulon Quarry­stone", // zero-width space, soft hyphen
  "Zebu‍‌lon Quar⁠rystone", // ZWJ, ZWNJ, word joiner
  "‮Zebulon‬ Quarry⁦stone⁩", // bidi override and isolates
  "﻿Zebulon Quarrys͏tone", // BOM, combining grapheme joiner
  "Zebulon️ Quarrystone\u{e0001}", // variation selector, tag character
  "Ｚｅｂｕｌｏｎ Ｑｕａｒｒｙｓｔｏｎｅ", // full width
  "Zébulon Quärrystöne", // accents
  "Zebuㅤlon Quarryᅟstone", // Hangul fillers
];
// Letters with no decomposition, folded identically on both sides.
const FOLDS = [
  ["Straße Søren Łódź Æsir Œuvre", ["strasse", "soren", "lodz", "aesir", "oeuvre"]],
  ["Ŋarra Ƶeta Ɍyan", ["ngarra", "zeta", "ryan"]],
];
const FIXTURE = [
  ...SPELLINGS,
  ...FOLDS.map(([s]) => s),
  "Plain ASCII words, with punctuation; and 3 numbers 350°F (175°C).",
  "ﬁne ﬂour, ½ cup, 1⁄2 tsp",
  "İstanbul ΟΔΟΣ café café Straße José",
  "o'brien-style — dashes – and ‘quotes’",
  "",
];

function py(args, opts = {}) {
  const r = spawnSync(PY[0], [...PY.slice(1), "-I", ...args], { encoding: "utf8", ...opts });
  if (r.error) throw new Error(`cannot start ${PY.join(" ")}: ${r.error.message}`);
  return r;
}

test("Python and Node tokenize and digest the fixture identically", () => {
  const dir = mkdtempSync(join(tmpdir(), "keyed-parity-"));
  try {
    const fx = join(dir, "fixture.json");
    writeFileSync(fx, JSON.stringify({ key: KEY, strings: FIXTURE }));
    const r = py([join(TOOLS, "keyed_norm.py"), fx]);
    assert.equal(r.status, 0, r.stderr);
    const pyOut = JSON.parse(r.stdout);
    const nodeOut = FIXTURE.map((s) => ({ tokens: tokens(s), digests: ngrams(tokens(s)).map((p) => digest(KEY, p)) }));
    assert.deepEqual(nodeOut, pyOut);
    for (const [i, s] of SPELLINGS.entries()) assert.deepEqual(nodeOut[i].tokens, ZB, `spelling ${i}: ${JSON.stringify(s)}`);
    assert.ok(tokens("José").includes("jose"));
    for (const [s, want] of FOLDS) assert.deepEqual(tokens(s), want);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a planted term digested by make_digests.py is caught by household-check.mjs, without echoing it", () => {
  const dir = mkdtempSync(join(tmpdir(), "keyed-planted-"));
  try {
    const deny = join(dir, "deny.txt");
    // BOM before the comment line: the comment must stay a comment.
    writeFileSync(deny, `﻿# test list\n${TERM}\nOzzie Bram Quillfeather\n`);
    const digests = join(dir, "digests.json");
    const env = { ...process.env, RECIPES_HMAC_KEY: KEY };
    const m = py([join(TOOLS, "make_digests.py"), "--denylist", deny, "--out", digests], { env });
    assert.equal(m.status, 0, m.stderr);
    assert.ok(!/zebulon|quarrystone/i.test(m.stdout + m.stderr));
    // 2 spellings of the two-word term + 4 of the three-word term; the BOM comment adds none.
    assert.equal(JSON.parse(readFileSync(digests, "utf8")).digests.length, 6);

    const exp = join(dir, "export");
    const recipes = join(exp, "recipes");
    mkdirSync(recipes, { recursive: true });
    const removed = join(dir, "removed.json");
    writeFileSync(removed, "[]");
    writeFileSync(join(recipes, "clean-stew.json"), JSON.stringify({ slug: "clean-stew", name: "Clean Stew", tips: ["Stir often."] }));
    const planted = { slug: "planted-stew", name: "Planted Stew", tips: ["Fine.", "Serve the way z​ebulon QUARRYSTONE likes it."] };
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify(planted));
    const check = (extra = {}, more = []) =>
      spawnSync(
        process.execPath,
        [join(TOOLS, "household-check.mjs"), "--export", exp, "--digests", digests, "--removed", removed, "--contributions", join(dir, "none"), ...more],
        { encoding: "utf8", env: { ...env, ...extra } },
      );

    const hit = check();
    assert.equal(hit.status, 1, hit.stderr);
    assert.match(hit.stderr, /export file #\d+\ttips\[1\]\tR10-keyed/);
    const out = hit.stderr + hit.stdout;
    assert.ok(!/planted-stew|clean-stew/.test(out), "the check must not print slugs or file names");
    assert.ok(!/zebulon|quarrystone/i.test(out), "the check must not print the term");

    // Run together, the term is caught by its concatenated digest.
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify({ ...planted, tips: ["By ZebulonQuarrystone."] }));
    assert.equal(check().status, 1);

    // In an object key, and nested under keys that are themselves the term: the path never shows them.
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify({ slug: "planted-stew", notes: { "zebulon quarrystone": 1 } }));
    assert.match(check().stderr, /\{key\}\tR10-keyed/);
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify({ slug: "planted-stew", zebulon: { quarrystone: { x: "Zebulon Quarrystone" } } }));
    const nested = check();
    assert.equal(nested.status, 1);
    assert.ok(!/zebulon|quarrystone/i.test(nested.stderr), nested.stderr);

    // Split across two neighbouring fields.
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify({ slug: "planted-stew", tips: ["Ask Zebulon", "Quarrystone knows."] }));
    assert.match(check().stderr, /\(across fields\)/);

    // A three-word term run together in part.
    writeFileSync(join(recipes, "planted-stew.json"), JSON.stringify({ slug: "planted-stew", tips: ["From OzzieBram Quillfeather."] }));
    assert.equal(check().status, 1);

    // In a built page, behind HTML entities; and an unknown file type stops the check.
    rmSync(join(recipes, "planted-stew.json"), { force: true });
    const site = join(dir, "dist");
    mkdirSync(join(site, "pagefind"), { recursive: true });
    writeFileSync(join(site, "index.html"), "<p>Ozzie Bram Quillfeather&#39;s stew</p>");
    writeFileSync(join(site, "card.png"), "not scanned");
    writeFileSync(join(site, "pagefind", "x.pf_fragment"), "skipped");
    assert.equal(check({}, ["--text", site]).status, 1);
    // Split by markup: across an inline tag, inside a word, and in an attribute.
    for (const html of ["<p>Ozzie <em>Bram</em> Quillfeather</p>", "<p>Ozzie Br<b>am</b> Quillfeather</p>", '<img alt="Ozzie Bram Quillfeather">', "<p>Ozzie&#66ram Quillfeather</p>"]) {
      writeFileSync(join(site, "index.html"), html);
      assert.equal(check({}, ["--text", site]).status, 1, html);
    }
    writeFileSync(join(site, "index.html"), "<p>Plain stew&#39;s fine &amp; good</p>");
    assert.equal(check({}, ["--text", site]).status, 0);
    // The owner's byline is exempt in the built site only, as the exact phrase.
    writeFileSync(deny, `${TERM}\nOzzie Bram Quillfeather\nKeith\nCrawford\n`);
    assert.equal(py([join(TOOLS, "make_digests.py"), "--denylist", deny, "--out", digests], { env }).status, 0);
    writeFileSync(join(site, "index.html"), '<span class="byline">from Keith Crawford</span> <a>Keith&nbsp;Crawford</a>');
    assert.equal(check({}, ["--text", site]).status, 0);
    for (const html of ["<p>Keith's stew</p>", "<p>Ask Crawford</p>", "<p>keith crawford</p>"]) {
      writeFileSync(join(site, "index.html"), html);
      assert.equal(check({}, ["--text", site]).status, 1, html);
    }
    writeFileSync(join(recipes, "byline-stew.json"), JSON.stringify({ slug: "byline-stew", tips: ["From Keith Crawford."] }));
    assert.equal(check().status, 1, "records get no byline exemption");
    rmSync(join(recipes, "byline-stew.json"), { force: true });
    writeFileSync(join(site, "index.html"), "<p>Plain stew</p>");
    writeFileSync(join(site, "odd.bin"), "x");
    assert.equal(check({}, ["--text", site]).status, 2);

    rmSync(join(recipes, "planted-stew.json"), { force: true });
    const ok = check();
    assert.equal(ok.status, 0, ok.stderr);

    // In the removed list.
    writeFileSync(removed, JSON.stringify([{ slug: "gone", reason: "Zebulon Quarrystone asked" }]));
    assert.match(check().stderr, /removed list/);
    writeFileSync(removed, "[]");

    // Setup errors fail closed.
    const wrongKey = check({ RECIPES_HMAC_KEY: OTHER_KEY });
    assert.equal(wrongKey.status, 2);
    assert.match(wrongKey.stderr, /does not match/);
    assert.equal(check({ RECIPES_HMAC_KEY: "" }).status, 2);
    assert.equal(check({ RECIPES_HMAC_KEY: "x".repeat(64) }).status, 2);
    writeFileSync(join(recipes, "stray.txt"), "x");
    assert.equal(check().status, 2, "non-JSON in export/ is refused");
    rmSync(join(recipes, "stray.txt"));
    writeFileSync(join(dir, "empty.json"), JSON.stringify({ version: 1, alg: "HMAC-SHA256", max_n: 6, key_id: "x", digests: [] }));
    const empty = spawnSync(process.execPath, [join(TOOLS, "household-check.mjs"), "--export", exp, "--digests", join(dir, "empty.json"), "--removed", removed], { encoding: "utf8", env });
    assert.equal(empty.status, 2);
    assert.equal(check({}, ["--removed", join(dir, "missing.json")]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("make_digests.py refuses a malformed key, an empty list and a word-less line", () => {
  const dir = mkdtempSync(join(tmpdir(), "keyed-make-"));
  try {
    const out = join(dir, "d.json");
    const run = (list, key = KEY) => {
      const f = join(dir, "deny.txt");
      writeFileSync(f, list);
      return py([join(TOOLS, "make_digests.py"), "--denylist", f, "--out", out], { env: { ...process.env, RECIPES_HMAC_KEY: key } });
    };
    assert.equal(run(`${TERM}\n`, "short").status, 2);
    assert.equal(run("# only a comment\n").status, 1);
    assert.equal(run(`${TERM}\n---\n`).status, 1);
    assert.equal(run("one two three four five six seven\n").status, 1);
    assert.equal(run("Зебулон\n").status, 1, "non-Latin term refused");
    assert.equal(run(`${TERM}\n`).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
