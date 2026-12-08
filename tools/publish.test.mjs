// publish.mjs against a throwaway git repo: the tree hash matches export-public.py's
// manifest_for(), a hash mismatch commits nothing, an approved hash commits with the fixed
// message and a sign-off, a removed record lands in data/removed.json, the keyed household check
// gates every commit, and an index-only change is still committed. Uses a made-up deny term and
// a throwaway key.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { treeHash } from "./publish.mjs";

const TOOLS = dirname(fileURLToPath(import.meta.url));
const PY = process.env.PYTHON ? [process.env.PYTHON] : process.platform === "win32" ? ["py", "-3.14"] : ["python3"];
const KEY = "0123456789abcdef".repeat(4);
const sha = (s) => createHash("sha256").update(s).digest("hex");

// manifest_for() from export-public.py, verbatim in behavior.
const MANIFEST_FOR = `
import hashlib, json, sys
from pathlib import Path
root = Path(sys.argv[1])
files = {}
for f in sorted(p for p in root.rglob("*") if p.is_file() and p.name != "manifest.json"):
    files[f.relative_to(root).as_posix()] = hashlib.sha256(f.read_bytes()).hexdigest()
print(hashlib.sha256("".join(f"{k}\\0{v}\\n" for k, v in files.items()).encode()).hexdigest())
`;

function writeExport(root, records, index = records) {
  const ex = join(root, "export");
  rmSync(ex, { recursive: true, force: true });
  mkdirSync(join(ex, "recipes"), { recursive: true });
  for (const r of records) writeFileSync(join(ex, "recipes", `${r.slug}.json`), JSON.stringify(r, null, 2) + "\n");
  writeFileSync(join(ex, "recipes.json"), JSON.stringify(index) + "\n");
  const { tree, files } = treeHash(ex);
  writeFileSync(join(ex, "manifest.json"), JSON.stringify({ export_version: 1, tree_sha256: tree, files }) + "\n");
  return tree;
}

function sh(cwd, cmd, args, env = {}) {
  return spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, ...env } });
}

test("tree hash matches export-public.py manifest_for(), including non-ASCII ordering", () => {
  const dir = mkdtempSync(join(tmpdir(), "pub-hash-"));
  try {
    const tree = writeExport(dir, [
      { slug: "a-stew", name: "A Stew" },
      { slug: "b-soup", name: "B Soup ½" },
      { slug: "zé", name: "accent" },
      { slug: "z\u{1f600}", name: "astral" },
      { slug: "zＡ", name: "fullwidth" },
    ]);
    const r = spawnSync(PY[0], [...PY.slice(1), "-I", "-c", MANIFEST_FOR, join(dir, "export")], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), tree);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("publish: hash gate, household gate, commit, removal, index-only change", () => {
  const dir = mkdtempSync(join(tmpdir(), "pub-repo-"));
  try {
    mkdirSync(join(dir, "data"));
    mkdirSync(join(dir, "tools"));
    writeFileSync(join(dir, "deny.txt"), "Zebulon Quarrystone\n");
    const digests = join(dir, "tools", "deny-digests.json");
    const m = spawnSync(PY[0], [...PY.slice(1), "-I", join(TOOLS, "make_digests.py"), "--denylist", join(dir, "deny.txt"), "--out", digests], {
      encoding: "utf8",
      env: { ...process.env, RECIPES_HMAC_KEY: KEY },
    });
    assert.equal(m.status, 0, m.stderr);

    const env = {
      PUBLISH_ROOT: dir,
      PUBLISH_GIT_EMAIL: "test@example.invalid",
      RECIPES_HMAC_KEY: KEY,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(dir, "no-global"),
    };
    const pub = (args, extra = {}) => sh(dir, process.execPath, [join(TOOLS, "publish.mjs"), ...args], { ...env, ...extra });
    const head = () => sh(dir, "git", ["rev-parse", "-q", "--verify", "HEAD"], env).stdout.trim();
    assert.equal(sh(dir, "git", ["init", "-q", "-b", "main"], env).status, 0);
    writeFileSync(join(dir, "data", "removed.json"), "[]\n");
    const t1 = writeExport(dir, [{ slug: "a-stew", name: "A Stew" }, { slug: "b-soup", name: "B Soup" }]);

    const plan = pub(["--plan"]);
    assert.equal(plan.status, 0, plan.stderr);
    assert.match(plan.stdout, /recipes: 2 added, 0 changed, 0 removed/);
    assert.match(plan.stdout, /household check: \d+ files clean/);
    assert.match(plan.stdout, new RegExp(`tree_sha256 ${t1}`));

    const noKeyPlan = pub(["--plan"], { RECIPES_HMAC_KEY: "" });
    assert.equal(noKeyPlan.status, 0);
    assert.match(noKeyPlan.stderr, /household check skipped/);
    const noKeyCommit = pub(["--commit", t1], { RECIPES_HMAC_KEY: "" });
    assert.equal(noKeyCommit.status, 2);
    assert.equal(head(), "", "nothing may be committed without the key");

    const wrong = pub(["--commit", sha("not the tree")]);
    assert.equal(wrong.status, 3);
    assert.match(wrong.stderr, /refusing to commit/);
    assert.equal(head(), "", "nothing may be committed");

    const ok = pub(["--commit", t1]);
    assert.equal(ok.status, 0, ok.stderr);
    const log = sh(dir, "git", ["log", "-1", "--format=%s%n%ae%n%b"], env).stdout;
    assert.match(log, /^recipes: 2 added, 0 changed, 0 removed\ntest@example\.invalid\n/);
    assert.match(log, /Signed-off-by: Keith Crawford <test@example\.invalid>/);

    // Unchanged export: nothing to publish.
    const same = pub(["--commit", t1]);
    assert.equal(same.status, 0, same.stderr);
    assert.match(same.stdout, /nothing to publish/);

    // Hand edit after export: refused before any hash comparison.
    writeFileSync(join(dir, "export", "recipes", "a-stew.json"), "{}\n");
    const edited = pub(["--plan"]);
    assert.equal(edited.status, 2);
    assert.match(edited.stderr, /recipes\/a-stew\.json/);

    // A deny-listed term: refused, and the term and slug are not printed.
    const tBad = writeExport(dir, [{ slug: "a-stew", name: "A Stew" }, { slug: "b-soup", name: "B Soup", tips: ["As ZEBULON quarrystone makes it."] }]);
    const before = head();
    const bad = pub(["--commit", tBad]);
    assert.equal(bad.status, 5, bad.stderr);
    assert.ok(!/zebulon|quarrystone/i.test(bad.stdout + bad.stderr));
    assert.equal(head(), before);

    // A manifest.json below the top: refused.
    writeExport(dir, [{ slug: "a-stew", name: "A Stew" }, { slug: "b-soup", name: "B Soup" }]);
    writeFileSync(join(dir, "export", "recipes", "manifest.json"), "{}\n");
    assert.equal(pub(["--plan"]).status, 2);

    // Index-only change: committed, not reported as nothing to publish.
    const tIdx = writeExport(dir, [{ slug: "a-stew", name: "A Stew" }, { slug: "b-soup", name: "B Soup" }], [{ slug: "b-soup" }, { slug: "a-stew" }]);
    const idx = pub(["--commit", tIdx]);
    assert.equal(idx.status, 0, idx.stderr);
    assert.match(idx.stdout, /committed: recipes: 0 added, 0 changed, 0 removed/);
    assert.notEqual(head(), before);

    // Uncommitted edit to removed.json: refused.
    writeFileSync(join(dir, "data", "removed.json"), '[{"slug":"x","date":"2026-01-01"}]\n');
    const t2 = writeExport(dir, [{ slug: "b-soup", name: "B Soup, better" }]);
    assert.equal(pub(["--commit", t2]).status, 2);
    sh(dir, "git", ["checkout", "--", "data/removed.json"], env);

    // Remove one, change one.
    const ok2 = pub(["--commit", t2]);
    assert.equal(ok2.status, 0, ok2.stderr);
    assert.match(ok2.stdout, /recipes: 0 added, 1 changed, 1 removed/);
    const removed = JSON.parse(readFileSync(join(dir, "data", "removed.json"), "utf8"));
    assert.deepEqual(removed.map((x) => x.slug), ["a-stew"]);
    assert.equal(sh(dir, "git", ["status", "--porcelain"], env).stdout.split("\n").filter((l) => /export|removed/.test(l)).length, 0);
    assert.match(sh(dir, "git", ["log", "-1", "--format=%B"], env).stdout, new RegExp(`^Tree-SHA256: ${t2}$`, "m"));

    // --verify: the deploy's gate.
    const v = pub(["--verify"]);
    assert.equal(v.status, 0, v.stderr);
    writeExport(dir, [{ slug: "b-soup", name: "B Soup, edited by hand" }]);
    assert.equal(pub(["--verify"]).status, 3, "export/ that differs from the approved tree is refused");
    assert.equal(sh(dir, "git", ["add", "export"], env).status, 0);
    assert.equal(sh(dir, "git", ["-c", "user.name=x", "-c", "user.email=someone@example.invalid", "commit", "-q", "-m", "edit"], env).status, 0);
    const forged = pub(["--verify"]);
    assert.equal(forged.status, 3);
    assert.match(forged.stderr, /not made by tools\/publish\.mjs/);

    // A failed commit leaves no staged files and no edited removed.json behind.
    const tFail = writeExport(dir, [{ slug: "c-pie", name: "C Pie" }]);
    writeFileSync(join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const beforeRemoved = readFileSync(join(dir, "data", "removed.json"), "utf8");
    const failed = pub(["--commit", tFail]);
    assert.equal(failed.status, 4, failed.stderr);
    assert.equal(readFileSync(join(dir, "data", "removed.json"), "utf8"), beforeRemoved);
    assert.equal(sh(dir, "git", ["diff", "--cached", "--name-only"], env).stdout.trim(), "");
    rmSync(join(dir, ".git", "hooks", "pre-commit"));
    assert.equal(pub(["--commit", tFail]).status, 0, "the retry is not blocked by the failed run");

    // A line-ending filter would commit bytes other than the approved ones: refused.
    writeFileSync(join(dir, ".gitattributes"), "* text=auto\n");
    const ex = join(dir, "export");
    writeFileSync(join(ex, "recipes", "c-pie.json"), '{\r\n "slug": "c-pie",\r\n "name": "C Pie, CRLF"\r\n}\r\n');
    const { tree: tCrlf, files: fCrlf } = treeHash(ex);
    writeFileSync(join(ex, "manifest.json"), JSON.stringify({ export_version: 1, tree_sha256: tCrlf, files: fCrlf }) + "\n");
    const crlf = pub(["--commit", tCrlf]);
    assert.equal(crlf.status, 3, crlf.stderr);
    assert.match(crlf.stderr, /staged files differ/);
    assert.equal(sh(dir, "git", ["diff", "--cached", "--name-only"], env).stdout.trim(), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
