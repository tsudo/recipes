#!/usr/bin/env node
// household-check.mjs — the keyed household check (ADR-0037).
//
//   RECIPES_HMAC_KEY=... node tools/household-check.mjs [--export export] [--removed data/removed.json]
//                                                        [--contributions contributions] [--text dist]
//                                                        [--digests tools/deny-digests.json]
//
// The deny list itself is private. tools/deny-digests.json holds only keyed digests of its
// normalized terms, in every spacing (see tools/make_digests.py), made on the owner's machine.
// This check normalizes every string and every object key in every JSON file under export/, in
// data/removed.json and in contributions/, and with --text every text file of a built site; forms
// every run of 1..MAX_N words; and compares each run's digest with that set. Each JSON file is
// also checked as one text, so a term split across two neighbouring fields is caught.
//
// --text: HTML, XML and SVG are entity-decoded first ("&#39;" becomes "'"); JSON is parsed. Fonts,
// images and PDFs are skipped by name, and dist/pagefind/ is skipped because it is built from the
// HTML checked here; the PDFs and PNGs are rendered from the records checked above. Any other
// file type stops the check, so a new kind of output cannot slip past unscanned.
//
// It runs in tools/publish.mjs before anything is committed, and in the deploy workflow on main
// before the build (records) and after it (--text dist). It never runs in a pull request: the key
// is not offered to pull request workflows. The owner runs it locally before merging one.
//
// A hit prints a file number, the field path and the rule id. Paths show the public schema's
// field names and array indexes only; any other object key prints as {key}. It never prints text, file names or
// slugs, because the Actions log is public.
//
// Limits: matching is by whole token, so a term inside a longer word ("Zebulons") is not caught;
// lookalike letters from other scripts are not folded (tools/keyed-norm.mjs).
//
// Fails closed: a missing or malformed key, a key that does not match the digest file, an empty
// digest set, an unexpected max_n, an unreadable input or an unknown file type stops the job.
//
// Exit codes: 0 clean, 1 hit, 2 setup error, 3 unexpected error.

import { readFileSync, readdirSync, existsSync, lstatSync } from "node:fs";
import { join, resolve, dirname, extname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tokens, ngrams, digest, MAX_N } from "./keyed-norm.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RULE = "R10-keyed";
const MARKUP_EXT = new Set([".html", ".xml", ".svg"]);
const PLAIN_EXT = new Set([".txt", ".md", ".cook", ".js", ".css"]);
const SKIP_EXT = new Set([".png", ".pdf", ".woff2", ".woff", ".ico", ".jpg", ".jpeg", ".webp", ".gif"]);

/** Field names the public schema defines (plus the removed list's): the only keys a hit path prints. */
function schemaFields() {
  const out = new Set(["slug", "date", "reason"]);
  const walk = (s) => {
    if (Array.isArray(s)) s.forEach(walk);
    else if (s && typeof s === "object") {
      if (s.properties && typeof s.properties === "object") for (const k of Object.keys(s.properties)) out.add(k);
      Object.values(s).forEach(walk);
    }
  };
  try {
    walk(JSON.parse(readFileSync(join(ROOT, "schema", "recipe.public.schema.json"), "utf8")));
  } catch {
    // No schema: every key prints as {key}, which is safe.
  }
  return out;
}
const FIELDS = schemaFields();
export const KEY_FORMAT = /^[0-9a-f]{64}$/;

export class SetupError extends Error {}

function args(argv) {
  const a = { export: "export", removed: "data/removed.json", contributions: "contributions", text: null, digests: "tools/deny-digests.json" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, "");
    if (!Object.hasOwn(a, k) || i + 1 >= argv.length || argv[i + 1].startsWith("--")) throw new SetupError(`unknown or incomplete argument ${argv[i]}`);
    a[k] = argv[++i];
  }
  return a;
}

/** [segments, text] for every string, number and boolean value and every object key under `value`. */
export function* strings(value, segs = []) {
  if (typeof value === "string") yield [segs, value];
  else if (typeof value === "number" || typeof value === "boolean") yield [segs, String(value)];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, [...segs, i]);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      yield [[...segs, { key: k }], k];
      yield* strings(v, [...segs, { key: k }]);
    }
  }
}

const hitIn = (text, key, set, maxN = MAX_N) => ngrams(tokens(text), maxN).some((p) => set.has(digest(key, p)));

/** Field paths in `value` whose text (or key) holds a deny-listed phrase; "(across fields)" for a split one. */
export function hits(value, key, set, maxN = MAX_N) {
  const show = (s) => {
    if (typeof s === "number") return `[${s}]`;
    if (typeof s === "string") return s;
    return FIELDS.has(s.key) ? `.${s.key}` : ".{key}";
  };
  const out = [];
  const all = [];
  for (const [segs, text] of strings(value)) {
    all.push(text);
    if (hitIn(text, key, set, maxN)) out.push(segs.map(show).join("").replace(/^\./, "") || "(root)");
  }
  if (!out.length && hitIn(all.join("\n"), key, set, maxN)) out.push("(across fields)");
  return out;
}

export function checkKey(key) {
  if (!KEY_FORMAT.test(key ?? "")) throw new SetupError("RECIPES_HMAC_KEY is missing or not 64 lowercase hex characters");
}

export function loadDigests(file, key) {
  let d;
  try {
    d = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new SetupError(`cannot read the digest file (${e.code ?? e.name})`);
  }
  if (d.version !== 1 || d.alg !== "HMAC-SHA256" || !Array.isArray(d.digests)) throw new SetupError("the digest file is not version 1");
  if (d.max_n !== MAX_N) throw new SetupError(`the digest file was made for max_n ${d.max_n}; this check uses ${MAX_N}`);
  if (d.digests.length === 0) throw new SetupError("the digest file is empty; refusing to pass a check that compares nothing");
  if (!d.digests.every((x) => /^[0-9a-f]{64}$/.test(x))) throw new SetupError("the digest file holds a malformed digest");
  if (digest(key, "recipes-key-id").slice(0, 12) !== d.key_id) throw new SetupError("RECIPES_HMAC_KEY does not match the key the digests were made with");
  return new Set(d.digests);
}

/** Every regular file under dir; links are refused. */
function files(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) throw new SetupError(`a link is not allowed among the checked files (file ${out.length + 1} of its folder)`);
    if (st.isDirectory()) out.push(...files(p));
    else out.push(p);
  }
  return out;
}

function parse(file, label) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new SetupError(`${label} is not valid JSON`);
  }
}

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", deg: "°", frac12: "½", frac14: "¼", frac34: "¾" };

/** Markup to text, three ways: tags as spaces ("Mary<br>Jo" reads as two words in a row), tags
 *  removed ("Ma<em>ry</em>" reads as one word), and as written (attribute values such as alt). */
export function markupText(s) {
  const t = s.replace(/<!--[\s\S]*?-->/g, " ");
  return [t.replace(/<[^>]*>/g, " "), t.replace(/<[^>]*>/g, ""), t].map(decodeEntities).join("\n");
}

/** HTML/XML character references to text; numeric ones without the closing ";" too, as browsers
 *  read them. An unknown named reference with its ";" becomes a space. */
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+;?|#\d+;?|[a-z][a-z0-9]*;?)/gi, (m, e) => {
    const closed = e.endsWith(";");
    e = e.replace(/;$/, "");
    if (e[0] !== "#") {
      if (closed) return NAMED[e.toLowerCase()] ?? " ";
      // Browsers also read "&nbsp" and "&amp" without the ";", taking the longest known name at
      // the start ("&nbspb" is a space then "b"). Anything else stays as written.
      const low = e.toLowerCase();
      const name = Object.keys(NAMED).filter((k) => low.startsWith(k)).sort((a, b) => b.length - a.length)[0];
      return name ? NAMED[name] + e.slice(name.length) : m;
    }
    const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : " ";
  });
}

/** The owner's public byline and attribution, exempt in built-site text only (the owner's
 *  decision, 2026-12-07). Exact phrase and case; records under export/ get no exemption, so the
 *  name in recipe content is still caught there. */
const OWNER_BYLINE = /Keith[\s ]+Crawford/g;

/** The text of one built-site file to check, or null for a file type skipped by design. */
function siteText(f) {
  const ext = extname(f).toLowerCase();
  if (SKIP_EXT.has(ext)) return null;
  const raw = readFileSync(f, "utf8");
  if (MARKUP_EXT.has(ext)) return markupText(raw);
  if (PLAIN_EXT.has(ext)) return raw;
  if (ext === ".json" || ext === ".webmanifest") {
    try {
      return [...strings(JSON.parse(raw))].map(([, t]) => t).join("\n");
    } catch {
      return raw;
    }
  }
  throw new SetupError(`site file of type '${ext || "(none)"}' is not known to this check; add it to a list in tools/household-check.mjs`);
}

/** Runs the whole check; returns the hit lines (empty when clean). Throws SetupError. */
export function run(opts, key, root = ROOT) {
  checkKey(key);
  const set = loadDigests(resolve(root, opts.digests), key);
  const found = [];
  let n = 0;

  const exportDir = resolve(root, opts.export);
  if (!existsSync(exportDir)) throw new SetupError(`export folder not found: ${opts.export}`);
  for (const f of files(exportDir)) {
    n++;
    if (extname(f).toLowerCase() !== ".json") throw new SetupError(`export file #${n} is not JSON; nothing else belongs in export/`);
    for (const p of hits(parse(f, `export file #${n}`), key, set)) found.push(`export file #${n}\t${p}\t${RULE}`);
    if (hitIn(relative(exportDir, f), key, set)) found.push(`export file #${n}\t(file name)\t${RULE}`);
  }

  const removed = resolve(root, opts.removed);
  if (!existsSync(removed)) throw new SetupError(`${opts.removed} is missing; it must exist, even as []`);
  for (const p of hits(parse(removed, "the removed list"), key, set)) found.push(`removed list\t${p}\t${RULE}`);

  const contrib = resolve(root, opts.contributions);
  if (existsSync(contrib)) {
    let c = 0;
    for (const f of files(contrib)) {
      c++;
      if (hitIn(readFileSync(f, "utf8"), key, set) || hitIn(relative(contrib, f), key, set)) found.push(`contribution file #${c}\t(text)\t${RULE}`);
    }
  }

  if (opts.text) {
    const dir = resolve(root, opts.text);
    if (!existsSync(dir)) throw new SetupError(`built site not found: ${opts.text}`);
    const index = join(dir, "pagefind") + sep;
    let t = 0;
    for (const f of files(dir)) {
      if (f.startsWith(index)) continue;
      const raw = siteText(f);
      if (raw === null) continue;
      const text = raw.replace(OWNER_BYLINE, " ");
      t++;
      if (hitIn(text, key, set) || hitIn(relative(dir, f), key, set)) found.push(`site file #${t}\t(text)\t${RULE}`);
    }
    n += t;
  }
  return { found, files: n, digests: set.size };
}

function main() {
  const a = args(process.argv.slice(2));
  // CHECK_ROOT: the pull request workflow runs the base branch's copy of this file over the PR checkout.
  const root = process.env.CHECK_ROOT ? resolve(process.env.CHECK_ROOT) : ROOT;
  const { found, files: n, digests } = run(a, process.env.RECIPES_HMAC_KEY ?? "", root);
  if (found.length) {
    console.error(`household-check: ${found.length} hit(s); run it locally with the key to find them, fix the private store, re-export, re-plan`);
    for (const line of found) console.error(line);
    process.exit(1);
  }
  console.log(`household-check: ${n} files clean against ${digests} digests`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`household-check: ${e instanceof SetupError ? e.message : `unexpected error (${e.name})`}`);
    process.exit(e instanceof SetupError ? 2 : 3);
  }
}
