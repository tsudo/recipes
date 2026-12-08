# Security Policy

Covers the site at recipes.keithcrawford.me and everything in this repository.

## Reporting

Report security and privacy problems privately, not in a public issue.

**Contact:** [keith@keithcrawford.me](mailto:keith@keithcrawford.me)
**Web:** [keithcrawford.me/connect](https://keithcrawford.me/connect#contact)
**GPG key:** [Public key](https://pages.keithcrawford.me/gpg-key) (Key ID: `0xC4C53435`)

GitHub's private vulnerability reporting is also open on this repository (Security tab, "Report a vulnerability").

## In scope

- Script injection on the site, or a way around its Content Security Policy
- A workflow that runs untrusted code with write access or a secret
- Secrets, tokens or keys committed to the repository or its history
- Personal information about a private person in a published recipe or anywhere in the repository
- A dependency vulnerability with a path to exploitation in the build or the site

Out of scope: findings with no demonstrated path to exploitation, social engineering, denial of service, and anything about GitHub Pages itself.

## Response

Reports are acknowledged within 48 hours. Personal-information reports are handled first: the recipe is taken down, then fixed. Please allow time for a fix before you disclose.

If you want credit, say so in the report; it goes in the fix commit.
