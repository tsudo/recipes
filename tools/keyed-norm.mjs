// keyed-norm.mjs — normalization and keyed digests for the household check (ADR-0037).
// tools/keyed_norm.py is the same algorithm in Python; tools/keyed-norm.test.mjs proves they agree.
//
//   normalize: NFKD; format characters (Unicode Cf: zero-width, soft hyphen, bidi controls,
//              BOM), combining marks (Unicode M: accents, variation selectors) and Hangul
//              fillers removed; lowercased; marks removed again (lowercasing İ adds one); letters
//              with no decomposition folded by FOLD (ß→ss, ø→o, ł→l ...)
//   tokens:    runs of letters and digits (Unicode L, N); everything else splits
//   digest:    HMAC-SHA256(key, tokens joined by one space), hex
//
// Matching is by whole token: a term inside a longer word ("Zebulons") is not caught.
// Lookalike letters from other scripts (Cyrillic а for Latin a) are not folded. Node and Python ship
// different Unicode versions; make_digests.py keeps terms to a-z and 0-9 so both read them alike.

import { createHmac } from "node:crypto";

export const MAX_N = 6;
const DROP = /[\p{Cf}\p{M}\u115f\u1160\u3164\uffa0]/gu;
const SPLIT = /[^\p{L}\p{N}]+/u;
export const FOLD = {
  ß: "ss", ø: "o", ł: "l", æ: "ae", œ: "oe", đ: "d", ð: "d", þ: "th", ı: "i", ħ: "h", ŧ: "t",
  ŋ: "ng", ĸ: "k", ƀ: "b", ɨ: "i", ƶ: "z", ȼ: "c", ɇ: "e", ɉ: "j", ƫ: "t", ƭ: "t", ȥ: "z", ɍ: "r", ɏ: "y", ƚ: "l", ȿ: "s", ɀ: "z",
};
const FOLD_RE = new RegExp(`[${Object.keys(FOLD).join("")}]`, "gu");

export function normalize(text) {
  return String(text).normalize("NFKD").replace(DROP, "").toLowerCase().replace(DROP, "").replace(FOLD_RE, (c) => FOLD[c]);
}

export function tokens(text) {
  return normalize(text).split(SPLIT).filter(Boolean);
}

export function digest(key, phrase) {
  return createHmac("sha256", key).update(phrase, "utf8").digest("hex");
}

/** Every run of 1..maxN consecutive tokens, as space-joined phrases. */
export function ngrams(toks, maxN = MAX_N) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    for (let n = 1; n <= maxN && i + n <= toks.length; n++) out.push(toks.slice(i, i + n).join(" "));
  }
  return out;
}
