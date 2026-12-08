import { test } from "node:test";
import assert from "node:assert/strict";
import { protectedPaths, contributionProblems } from "./check-pr.mjs";

const GOOD = `# Skillet Chicken

A quick skillet dinner.

Serves: 4
Total time: 30 min
Source: my own recipe
Credit as: anonymous

## Ingredients

- 1 lb chicken thighs

## Method

1. Cook the chicken to 165°F (74°C), about 12 minutes.
`;

test("generated paths are protected from everyone; the checks from all but the owner", () => {
  const files = ["src/x.astro", "export/recipes/a.json", "Export/x.json", "data/removed.json", "data/other.json", "tools/deny-digests.json", ".github/workflows/deploy.yml"];
  const hit = (author) => protectedPaths(files, author).map((p) => p.split(":")[0]);
  assert.deepEqual(hit("someone"), ["export/recipes/a.json", "Export/x.json", "data/removed.json", "tools/deny-digests.json", ".github/workflows/deploy.yml"]);
  assert.deepEqual(hit("tsudo"), ["export/recipes/a.json", "Export/x.json", "data/removed.json"]);
  assert.deepEqual(hit("dependabot[bot]"), ["export/recipes/a.json", "Export/x.json", "data/removed.json", "tools/deny-digests.json"]);
  assert.deepEqual(protectedPaths(["package.json", "tools/x.test.mjs", "schema/recipe.public.schema.json"], "someone").length, 3);
  assert.deepEqual(protectedPaths(["package.json", "pnpm-lock.yaml"], "dependabot[bot]"), []);
  // A path with a quote or non-ASCII character arrives raw (git diff -z), so it is matched as-is.
  assert.equal(protectedPaths(['export/recipes/café "x".json'], "tsudo").length, 1);
});

test("a proposal in the documented format passes", () => {
  assert.deepEqual(contributionProblems("skillet-chicken.md", GOOD), []);
});

test("format problems are reported", () => {
  assert.ok(contributionProblems("Skillet Chicken.md", GOOD).some((p) => p.includes("file name")));
  assert.ok(contributionProblems("a.md", GOOD.replace("## Method", "## Steps")).some((p) => p.includes("Method")));
  for (const t of ["165°F", "165 °F", "165F", "165 F"]) {
    assert.ok(contributionProblems("a.md", GOOD.replace("165°F (74°C)", t)).some((p) => p.includes("°C")), t);
  }
  assert.deepEqual(contributionProblems("a.md", GOOD.replace("165°F (74°C)", "165 F (74 °C)")).filter((p) => p.includes("°C")), []);
  for (const t of ["165&deg;F", "165 deg F", "165 deg. F"]) {
    assert.ok(contributionProblems("a.md", GOOD.replace("165°F (74°C)", t)).some((p) => p.includes("°C")), t);
  }
  assert.ok(contributionProblems("a.md", GOOD + "\n<script>x</script>\n").some((p) => p.includes("HTML")));
  assert.ok(contributionProblems("a.md", GOOD + "\n[x](http://example.com)\n").some((p) => p.includes("https")));
  assert.ok(contributionProblems("a.md", GOOD.replace("Credit as: anonymous", "")).some((p) => p.includes("Credit as")));
});
