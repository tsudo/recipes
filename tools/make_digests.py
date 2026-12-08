"""make_digests.py — write tools/deny-digests.json from the private deny list (ADR-0037).

Runs on the owner's workstation only. The key comes from the environment (RECIPES_HMAC_KEY),
injected by the credential wrapper; it is never read from or written to a file here.

  RECIPES_HMAC_KEY=... py -3.14 tools/make_digests.py --denylist <path> [--out tools/deny-digests.json]

Prints counts only. Never prints, logs or echoes a term.

Each term gives one digest for every way of writing it with each gap a space or nothing, so
"Mary Jo Smith" is caught as "MaryJo Smith" and "MaryJoSmith" too. Terms must normalize to a-z
and 0-9 only: the check runs in Node, whose Unicode tables can differ from Python's, and plain
Latin letters normalize the same in both. The file may start with a BOM.

The key is 32 bytes from a CSPRNG (secrets.token_hex(32)), stored in Bitwarden as service
recipes-hmac. Rotating it: mint a new key, rerun this script, update the RECIPES_HMAC_KEY repo
secret. Old digest files stay in git history; they are useless without the old key, so delete
the old key from Bitwarden once the new one is live.

Error and rescue map:
  key           | missing or not 64 hex chars   | exit 2, says which
  deny list     | missing / unreadable / not UTF-8 | exit 2, the error class only
  non-Latin     | a term outside a-z, 0-9       | exit 1, count only
  empty term    | a line with no letters/digits | exit 1, count only; fix the line
  long term     | more than MAX_N tokens        | exit 1, count only; raise MAX_N in both normalizers
  no digests    | deny list has no terms        | exit 1; an empty file would pass every check
  write         | I/O error                     | exit 2, the OS error code
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from keyed_norm import MAX_N, digest, tokens  # noqa: E402

VERSION = 1


def key_id(key: bytes) -> str:
    """Identifies the key without revealing it, so CI can tell a stale digest file from a hit."""
    return digest(key, "recipes-key-id")[:12]


def groupings(toks: list[str]) -> list[str]:
    """Every way to write the term with each gap a space or nothing: "mary jo smith",
    "maryjo smith", "mary josmith", "maryjosmith". At most 2**(MAX_N-1) = 32 per term."""
    out = []
    for mask in range(2 ** (len(toks) - 1)):
        s = toks[0]
        for i, t in enumerate(toks[1:]):
            s += ("" if mask >> i & 1 else " ") + t
        out.append(s)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--denylist", type=Path, required=True)
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parent / "deny-digests.json")
    a = ap.parse_args()

    raw = os.environ.get("RECIPES_HMAC_KEY", "")
    if not raw:
        print("make_digests: RECIPES_HMAC_KEY is not set", file=sys.stderr)
        return 2
    if not re.fullmatch(r"[0-9a-f]{64}", raw):
        print("make_digests: RECIPES_HMAC_KEY is not 64 lowercase hex characters", file=sys.stderr)
        return 2
    key = raw.encode("utf-8")

    try:
        lines = a.denylist.read_text(encoding="utf-8-sig").split("\n")
    except (OSError, UnicodeDecodeError) as e:
        print(f"make_digests: cannot read the deny list ({e.__class__.__name__})", file=sys.stderr)
        return 2

    digests, long_terms, empty, non_ascii = set(), 0, 0, 0
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        toks = tokens(line)
        if not toks:
            empty += 1
        elif len(toks) > MAX_N:
            long_terms += 1
        elif not all(re.fullmatch(r"[a-z0-9]+", t) for t in toks):
            non_ascii += 1
        else:
            digests.update(digest(key, p) for p in groupings(toks))

    if non_ascii:
        print(f"make_digests: {non_ascii} term(s) normalize to letters outside a-z; write them in Latin letters", file=sys.stderr)
        return 1
    if empty:
        print(f"make_digests: {empty} line(s) have no letters or digits; fix or remove them", file=sys.stderr)
        return 1
    if long_terms:
        print(f"make_digests: {long_terms} term(s) longer than {MAX_N} words; raise MAX_N in keyed_norm.py and keyed-norm.mjs", file=sys.stderr)
        return 1
    if not digests:
        print("make_digests: the deny list has no terms; refusing to write an empty digest file", file=sys.stderr)
        return 1

    body = {"version": VERSION, "alg": "HMAC-SHA256", "max_n": MAX_N, "key_id": key_id(key), "digests": sorted(digests)}
    try:
        tmp = a.out.with_suffix(".tmp")
        tmp.write_text(json.dumps(body, indent=1) + "\n", encoding="utf-8", newline="\n")
        os.replace(tmp, a.out)
    except OSError as e:
        print(f"make_digests: cannot write {a.out} ({e.errno})", file=sys.stderr)
        return 2
    print(f"make_digests: {len(digests)} digests written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
