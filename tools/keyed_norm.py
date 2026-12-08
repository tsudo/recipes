"""keyed_norm.py — the Python side of the household check's normalization (ADR-0037).

Same algorithm as tools/keyed-norm.mjs; tools/keyed-norm.test.mjs runs both on one fixture.

  normalize: NFKD; format characters (Unicode Cf), combining marks (Unicode M) and Hangul
             fillers removed; lowercased; marks removed again (lowercasing İ adds one); letters
             with no decomposition folded by FOLD
  tokens:    runs of letters and digits (Unicode L, N); everything else splits
  digest:    HMAC-SHA256(key, tokens joined by one space), hex

Run as a script for the parity test:  keyed_norm.py <fixture.json>  (prints JSON on stdout)
"""
from __future__ import annotations

import hashlib
import hmac
import json
import sys
import unicodedata

MAX_N = 6
FOLD = {
    "ß": "ss", "ø": "o", "ł": "l", "æ": "ae", "œ": "oe", "đ": "d", "ð": "d", "þ": "th", "ı": "i", "ħ": "h", "ŧ": "t",
    "ŋ": "ng", "ĸ": "k", "ƀ": "b", "ɨ": "i", "ƶ": "z", "ȼ": "c", "ɇ": "e", "ɉ": "j", "ƫ": "t", "ƭ": "t", "ȥ": "z", "ɍ": "r",
    "ɏ": "y", "ƚ": "l", "ȿ": "s", "ɀ": "z",
}
_FILLERS = {"\u115f", "\u1160", "\u3164", "\uffa0"}


def _drop(text: str) -> str:
    return "".join(
        c for c in text
        if c not in _FILLERS and unicodedata.category(c) != "Cf" and unicodedata.category(c)[0] != "M"
    )


def normalize(text: str) -> str:
    s = _drop(_drop(unicodedata.normalize("NFKD", str(text))).lower())
    return "".join(FOLD.get(c, c) for c in s)


def _word_char(c: str) -> bool:
    return unicodedata.category(c)[0] in ("L", "N")


def tokens(text: str) -> list[str]:
    out, cur = [], []
    for c in normalize(text):
        if _word_char(c):
            cur.append(c)
        elif cur:
            out.append("".join(cur))
            cur = []
    if cur:
        out.append("".join(cur))
    return out


def digest(key: bytes, phrase: str) -> str:
    return hmac.new(key, phrase.encode("utf-8"), hashlib.sha256).hexdigest()


def ngrams(toks: list[str], max_n: int = MAX_N) -> list[str]:
    return [" ".join(toks[i:i + n]) for i in range(len(toks)) for n in range(1, max_n + 1) if i + n <= len(toks)]


def _main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: keyed_norm.py <fixture.json>", file=sys.stderr)
        return 2
    with open(argv[1], encoding="utf-8") as f:
        fx = json.load(f)
    key = fx["key"].encode("utf-8")
    out = [{"tokens": tokens(s), "digests": [digest(key, p) for p in ngrams(tokens(s))]} for s in fx["strings"]]
    sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(_main(sys.argv))
