# Contributing

Two kinds of contribution are welcome: recipe proposals, and fixes to the site and tools.

Every commit needs a Developer Certificate of Origin sign-off: a `Signed-off-by: Your Name <you@example.com>` line, which `git commit -s` adds. The sign-off states that you have the right to submit the work under this repository's licenses ([developercertificate.org](https://developercertificate.org/)). A check on every pull request rejects commits without one.

## Proposing a recipe

Recipes on the site are exported from a private store, so a proposal is not merged into `export/` directly. Open a pull request that adds one file to `contributions/`, named `<your-recipe-slug>.md`, using the format in [contributions/README.md](contributions/README.md). If it is accepted, it is rewritten into the house format, credited to you, and published under CC BY-SA 4.0.

By submitting a recipe you agree to license your text under CC BY-SA 4.0. Under US copyright law a bare list of ingredients is not protected, but the wording of a method can be: write the steps in your own words. Do not paste a recipe from a book, a website or a package. If your recipe is adapted from one, say which in the Source line, and the published recipe will credit it.

Leave out anything that identifies a private person: names of family and friends, home towns, schools.

## Fixing the site or tools

1. Fork, branch, make the change.
2. `pnpm install --frozen-lockfile --ignore-scripts`, then `pnpm test`.
3. `pnpm build` if you changed the template, the styles or the renderer. Every PDF must stay at two pages or fewer.
4. Open a pull request against `main`. Keep it to one change.

Do not edit anything under `export/` or `data/removed.json`; those come from the publish step, and a pull request that changes them is closed. The checks themselves (`.github/`, the household check and its digests, the publish and pull request scripts) are changed only by the maintainer.

Before merging a proposal from a fork, the maintainer runs the household check on the pull request's branch locally, since fork pull requests get no secrets.

New dependencies need a reason in the pull request. Versions are pinned exactly and installed with scripts off.

## Reporting a problem with a recipe

A wrong quantity, a missing step or an unsafe temperature: open an issue with the "Recipe problem" form. Safety problems are fixed first.

## Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
