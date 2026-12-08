#!/usr/bin/env node
// publish.mjs — turn a reviewed export into one commit (ADR-0037 publish path).
//
//   node tools/publish.mjs --plan                 show what changed and the tree hash to approve
//   node tools/publish.mjs --commit <tree_sha256> commit export/ if, and only if, it still hashes
//                                                 to the approved value
//   node tools/publish.mjs --verify               (deploy) export/ is the tree its publish commit
//                                                 approved
//
// The commit carries a "Tree-SHA256: <hash>" trailer. The staged bytes, and again the committed
// ones, are checked against the approved hashes; if anything fails, HEAD, the index and
// data/removed.json are put back as they were. --verify lets the deploy refuse an export/ that
// did not come through this script by mistake; it does not prove who made the commit.
//
// export/ is written by the private store's export-public.py and replaced wholesale on each run:
// export/recipes/<slug>.json, export/recipes.json and export/manifest.json. This script never
// edits a record. It checks the manifest against the files, diffs every export file against
// HEAD, runs the keyed household check, and commits export/ plus data/removed.json with the
// fixed message "recipes: <n> added, <n> changed, <n> removed", signed off for DCO. It never
// pushes.
//
// data/removed.json is not part of the approved tree hash: --commit derives it mechanically
// from the removed slugs that --plan lists, and refuses to start if the file has uncommitted
// edits, so nothing reaches the commit that --plan did not show.
//
// The household check needs RECIPES_HMAC_KEY (run under bws-env.sh --service recipes-hmac).
// --plan without the key warns and goes on; --commit without it stops.
//
// Error and rescue map:
//   usage / input | bad arguments, unreadable JSON, link in export/ | exit 2, says which
//   manifest      | missing / files differ from it                  | exit 2, lists the paths that differ
//   approved hash | differs from the tree now                       | exit 3, prints both hashes, commits nothing
//   git           | not a repo / command fails                      | exit 4, git's own message
//   household     | a deny-listed term, or no key at --commit       | exit 5 hit / 2 setup; commits nothing
//   nothing to do | no export file differs from HEAD                | exit 0, commits nothing

import { readFileSync, writeFileSync, readdirSync, lstatSync, existsSync, rmSync } from "node:fs";
import { join, resolve, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { run as householdRun, SetupError } from "./household-check.mjs";

// PUBLISH_ROOT exists for the test suite, which runs the script against a throwaway repo.
const ROOT = process.env.PUBLISH_ROOT ? resolve(process.env.PUBLISH_ROOT) : resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXPORT = "export";
const REMOVED = "data/removed.json";
const DIGESTS = process.env.PUBLISH_DIGESTS || "tools/deny-digests.json";
// The overrides exist for the test suite; say so whenever one is in effect.
for (const v of ["PUBLISH_ROOT", "PUBLISH_DIGESTS", "PUBLISH_GIT_EMAIL"]) if (process.env[v]) console.warn(`publish: ${v} is set (${process.env[v]}); this is the test override`);
const MAX_BUFFER = 512 * 1024 * 1024;
const TRAILER = "Tree-SHA256";
// The GitHub noreply identity: publishes never carry a personal address.
export const IDENTITY = { name: "Keith Crawford", email: process.env.PUBLISH_GIT_EMAIL || "2959153+tsudo@users.noreply.github.com" };

class PublishError extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function readJson(file, label) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new PublishError(2, `${label} is not readable JSON (${e.code ?? e.name})`);
  }
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) throw new PublishError(2, `${relative(ROOT, p).split(sep).join("/")} is a link; export/ holds regular files only`);
    if (st.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

/** Code-point order, as Python compares str. */
function cpCompare(a, b) {
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
}

/** Python pathlib ordering: compare path parts, not whole strings. */
function partsCompare(a, b) {
  const x = a.split("/"), y = b.split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return cpCompare(x[i], y[i]);
  return x.length - y.length;
}

/** Same algorithm as export-public.py manifest_for(): every file but manifest.json. */
export function treeHash(root) {
  const all = walk(root).map((p) => relative(root, p).split(sep).join("/"));
  const nested = all.filter((p) => p.includes("/") && p.split("/").pop() === "manifest.json");
  if (nested.length) throw new PublishError(2, `manifest.json belongs only at the top of export/: ${nested.join(", ")}`);
  const files = all.filter((p) => p !== "manifest.json").sort(partsCompare);
  const map = {};
  for (const f of files) map[f] = sha256(readFileSync(join(root, f)));
  const tree = sha256(Buffer.from(Object.entries(map).map(([k, v]) => `${k}\0${v}\n`).join(""), "utf8"));
  return { tree, files: map };
}

function git(args, { allowFail = false, encoding = "utf8" } = {}) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding, maxBuffer: MAX_BUFFER });
  if (r.error) throw new PublishError(4, `git could not start: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) throw new PublishError(4, `git ${args[0]} failed: ${String(r.stderr || r.stdout).trim()}`);
  return r;
}

function verifyManifest(root) {
  const mf = join(root, "manifest.json");
  if (!existsSync(mf)) throw new PublishError(2, `${EXPORT}/manifest.json is missing; run the export first`);
  const man = readJson(mf, `${EXPORT}/manifest.json`);
  const now = treeHash(root);
  const names = new Set([...Object.keys(man.files ?? {}), ...Object.keys(now.files)]);
  const bad = [...names].filter((n) => man.files?.[n] !== now.files[n]).sort();
  if (bad.length || man.tree_sha256 !== now.tree) {
    throw new PublishError(2, `export/ does not match its manifest (edited after export?):\n  ${bad.join("\n  ") || "(tree hash only)"}`);
  }
  now.files["manifest.json"] = sha256(readFileSync(mf));
  return now;
}

const hasHead = () => git(["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true }).status === 0;

/** export-relative path -> content hash for every file under export/ at HEAD. */
function headFiles() {
  if (!hasHead()) return {};
  const ls = git(["ls-tree", "-r", "-z", "HEAD", "--", `${EXPORT}/`]).stdout;
  const out = {};
  for (const entry of ls.split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    const blob = git(["cat-file", "blob", meta.split(" ")[2]], { encoding: "buffer" });
    out[path.slice(EXPORT.length + 1)] = sha256(blob.stdout);
  }
  return out;
}

const records = (files) => {
  const out = {};
  for (const [p, h] of Object.entries(files)) if (/^recipes\/[^/]+\.json$/.test(p)) out[p.slice(8, -5)] = h;
  return out;
};

/** Record-level diff of two export file maps, plus whether any export file differs at all. */
export function diff(beforeFiles, afterFiles) {
  const before = records(beforeFiles), after = records(afterFiles);
  const added = Object.keys(after).filter((s) => !(s in before)).sort();
  const removed = Object.keys(before).filter((s) => !(s in after)).sort();
  const changed = Object.keys(after).filter((s) => s in before && before[s] !== after[s]).sort();
  const names = new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)]);
  const anyFile = [...names].some((n) => beforeFiles[n] !== afterFiles[n]);
  return { added, changed, removed, anyFile };
}

const message = (d) => `recipes: ${d.added.length} added, ${d.changed.length} changed, ${d.removed.length} removed`;

/** Runs the keyed check. required=false skips with a warning when there is no key. */
function household(required) {
  const key = process.env.RECIPES_HMAC_KEY ?? "";
  if (!key && !required) {
    console.warn("household check skipped: RECIPES_HMAC_KEY is not set (run under bws-env.sh --service recipes-hmac); --commit will require it");
    return;
  }
  let res;
  try {
    res = householdRun({ export: EXPORT, removed: REMOVED, contributions: "contributions", text: null, digests: DIGESTS }, key, ROOT);
  } catch (e) {
    if (e instanceof SetupError) throw new PublishError(2, `household check: ${e.message}`);
    throw e;
  }
  if (res.found.length) throw new PublishError(5, `household check: ${res.found.length} hit(s); fix the private store, re-export, re-plan\n${res.found.join("\n")}`);
  console.log(`household check: ${res.files} files clean against ${res.digests} digests`);
}

function plan({ required = false } = {}) {
  const root = join(ROOT, EXPORT);
  if (!existsSync(root) || lstatSync(root).isSymbolicLink()) throw new PublishError(2, `${EXPORT}/ is missing or a link`);
  const now = verifyManifest(root);
  const d = diff(headFiles(), now.files);
  for (const label of ["added", "changed", "removed"]) if (d[label].length) console.log(`${label} (${d[label].length}):\n  ${d[label].join("\n  ")}`);
  if (d.anyFile && !d.added.length && !d.changed.length && !d.removed.length) console.log("index or manifest changed; no record changed");
  household(required);
  console.log(d.anyFile ? message(d) : "nothing to publish");
  console.log(`tree_sha256 ${now.tree}`);
  return { now, d };
}

/** The removed list after this publish: today's removals added, anything live again dropped. */
function projectRemoved(current, d, now) {
  if (!Array.isArray(current) || !current.every((x) => x && typeof x.slug === "string")) {
    throw new PublishError(2, `${REMOVED} must be a list of {slug, date} entries`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const have = new Set(current.map((x) => x.slug));
  const list = [...current];
  for (const slug of d.removed) if (!have.has(slug)) list.push({ slug, date: today });
  const live = new Set(Object.keys(records(now.files)));
  return list.filter((x) => !live.has(x.slug));
}

function commit(approved) {
  if (!/^[0-9a-f]{64}$/.test(approved ?? "")) throw new PublishError(2, "--commit needs the 64-character tree_sha256 from --plan");
  const file = join(ROOT, REMOVED);
  if (hasHead() && git(["status", "--porcelain", "--", REMOVED]).stdout.trim()) {
    throw new PublishError(2, `${REMOVED} has uncommitted edits; commit or discard them first`);
  }
  const { now, d } = plan({ required: true });
  if (now.tree !== approved) {
    throw new PublishError(3, `refusing to commit: export/ changed since approval\n  approved ${approved}\n  now      ${now.tree}`);
  }
  if (!d.anyFile) return;

  const original = existsSync(file) ? readFileSync(file, "utf8") : null;
  const prior = original === null ? [] : readJson(file, REMOVED);
  const next = projectRemoved(prior, d, now);
  // Rewrite only when the list itself changes, so a formatting-only difference never reaches a
  // commit unseen by --plan.
  const same = original !== null && JSON.stringify(prior) === JSON.stringify(next);
  const text = same ? original : JSON.stringify(next, null, 1) + "\n";
  let committed = false;
  // Puts the index, HEAD and data/removed.json back as they were; says so if it cannot.
  const restore = (cause) => {
    const left = [];
    try {
      if (original === null) rmSync(file, { force: true });
      else writeFileSync(file, original);
    } catch (e) {
      left.push(`${REMOVED} not restored (${e.code ?? e.name})`);
    }
    if (committed) {
      const undo = hadHead ? git(["reset", "-q", "--soft", "HEAD~1"], { allowFail: true }) : git(["update-ref", "-d", "HEAD"], { allowFail: true });
      if (undo.status !== 0) left.push("the commit was not undone");
    }
    const r = hadHead
      ? git(["reset", "-q", "--", EXPORT, REMOVED], { allowFail: true })
      : git(["rm", "-r", "-q", "--cached", "--ignore-unmatch", "--", EXPORT, REMOVED], { allowFail: true });
    if (r.status !== 0) left.push("files are still staged");
    if (left.length) throw new PublishError(4, `${cause.message}\nrollback incomplete: ${left.join("; ")}; check git status before retrying`);
  };
  const hadHead = hasHead();
  try {
    if (text !== original) {
      writeFileSync(file, text);
      household(true);
    }
    git(["add", "--all", "--", EXPORT, REMOVED]);
    const want = expectedIds(now, text);
    compareIds(stagedIds(), want, "staged files");
    git([
      "-c", `user.name=${IDENTITY.name}`,
      "-c", `user.email=${IDENTITY.email}`,
      "commit", "--signoff", "-m", message(d), "--trailer", `${TRAILER}: ${now.tree}`, "--", EXPORT, REMOVED,
    ]);
    committed = true;
    // A commit hook could have changed files after the check above: compare what was committed.
    compareIds(headIds(), want, "committed files");
  } catch (e) {
    restore(e);
    throw e;
  }
  console.log(`committed: ${message(d)} (not pushed)`);
}

/** git's object id for a blob, in the repository's hash (sha1 or sha256). */
function blobId(buf, len) {
  const h = createHash(len === 64 ? "sha256" : "sha1");
  return h.update(`blob ${buf.length}\0`).update(buf).digest("hex");
}

/** path -> git blob id for every approved file plus the projected removed list. */
function expectedIds(now, removedText) {
  const len = (git(["rev-parse", "--show-object-format"], { allowFail: true }).stdout.trim() === "sha256") ? 64 : 40;
  const out = {};
  for (const [p, h] of Object.entries(now.files)) {
    const buf = readFileSync(join(ROOT, EXPORT, p));
    if (sha256(buf) !== h) throw new PublishError(3, `refusing to commit: ${EXPORT}/${p} changed after the hash check`);
    out[`${EXPORT}/${p}`] = blobId(buf, len);
  }
  out[REMOVED] = blobId(Buffer.from(removedText, "utf8"), len);
  return out;
}

function parseIds(stdout, idField) {
  const out = {};
  for (const entry of stdout.split("\0").filter(Boolean)) {
    const [meta, path] = entry.split("\t");
    out[path] = meta.split(" ")[idField];
  }
  return out;
}
const stagedIds = () => parseIds(git(["ls-files", "-s", "-z", "--", EXPORT, REMOVED]).stdout, 1);
const headIds = () => parseIds(git(["ls-tree", "-r", "-z", "HEAD", "--", EXPORT, REMOVED]).stdout, 2);

/** The index or HEAD must hold exactly the approved bytes: catches line-ending filters, ignored
 *  files, edits after the hash check, and hooks that rewrite files. */
function compareIds(have, want, what) {
  const names = new Set([...Object.keys(have), ...Object.keys(want)]);
  const bad = [...names].filter((p) => have[p] !== want[p]).sort();
  if (bad.length) throw new PublishError(3, `refusing to commit: the ${what} differ from the approved tree (line endings, .gitignore, a hook or an edit):\n  ${bad.join("\n  ")}`);
}

/** For the deploy workflow: export/ matches its manifest, and the last commit that touched it is
 *  a publish commit whose trailer names that same tree. This guards against mistakes: a commit
 *  that bypassed publish.mjs, or an export/ edited after it. It does not prove who made the
 *  commit (identity, subject and trailer are text); only the owner can push to main, and signed
 *  publish commits are a phase 5 decision. */
function verify() {
  const root = join(ROOT, EXPORT);
  if (!existsSync(root) || lstatSync(root).isSymbolicLink()) throw new PublishError(2, `${EXPORT}/ is missing or a link`);
  const now = verifyManifest(root);
  const log = git(["log", "-1", "--format=%ae%x00%B", "--", `${EXPORT}/`]).stdout;
  if (!log) throw new PublishError(2, `no commit touches ${EXPORT}/ (is the checkout shallow?)`);
  const [email, body] = log.split("\0");
  const subject = body.split("\n")[0];
  const trailer = new RegExp(`^${TRAILER}: ([0-9a-f]{64})$`, "m").exec(body)?.[1];
  if (email !== IDENTITY.email || !/^recipes: \d+ added, \d+ changed, \d+ removed$/.test(subject)) {
    throw new PublishError(3, `the last change to ${EXPORT}/ was not made by tools/publish.mjs`);
  }
  if (trailer !== now.tree) throw new PublishError(3, `${EXPORT}/ does not match the tree its publish commit approved\n  approved ${trailer ?? "(none)"}\n  now      ${now.tree}`);
  console.log(`verify: ${EXPORT}/ is the approved tree ${now.tree}`);
}

function main(argv) {
  if (argv[0] === "--plan" && argv.length === 1) return plan();
  if (argv[0] === "--commit" && argv.length === 2) return commit(argv[1]);
  if (argv[0] === "--verify" && argv.length === 1) return verify();
  throw new PublishError(2, "usage: publish.mjs --plan | --commit <tree_sha256> | --verify");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`publish: ${e instanceof PublishError ? e.message : `unexpected error (${e.name}: ${e.message})`}`);
    process.exit(e instanceof PublishError ? e.code : 1);
  }
}
