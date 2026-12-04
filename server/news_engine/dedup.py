"""Duplicates and near-duplicates (docs/NEWS_ENGINE.md §8 step 4).

- exact: a hash of the normalised title, body and attachment link
- near:  MinHash over word 3-shingles; a Jaccard estimate of 0.8 or more is the same text
"""

from __future__ import annotations

import hashlib
import re

NUM_PERM = 48
NEAR = 0.8
_MASK = (1 << 61) - 1
_PRIME = (1 << 61) - 1
# Fixed coefficients so signatures stay comparable across runs and machines.
_COEF = [
    (int.from_bytes(hashlib.blake2b(f"a{i}".encode(), digest_size=8).digest(), "big") % _PRIME | 1,
     int.from_bytes(hashlib.blake2b(f"b{i}".encode(), digest_size=8).digest(), "big") % _PRIME)
    for i in range(NUM_PERM)
]
_LEAD = re.compile(r"^.{0,140}? has (?:informed|submitted)(?: to)? (?:the )?exchanges?,?\s*(?:about|regarding|that)?", re.I)
_STOP = {"the", "a", "an", "of", "to", "in", "on", "for", "and", "with", "by", "at", "is", "has", "its", "from", "as", "ltd", "limited"}


def normalise(text: str) -> str:
    t = _LEAD.sub("", text or "").lower()
    t = re.sub(r"&#?\w+;", " ", t)
    t = re.sub(r"[^a-z0-9₹%.]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def content_hash(title: str, body: str = "", url: str | None = None) -> str:
    base = normalise(title) + "|" + normalise(body)[:2000] + "|" + (url or "").split("?")[0].lower()
    return hashlib.blake2b(base.encode(), digest_size=16).hexdigest()


def _h(s: str) -> int:
    return int.from_bytes(hashlib.blake2b(s.encode(), digest_size=8).digest(), "big")


def shingles(text: str, k: int = 3) -> set[int]:
    words = [w for w in normalise(text).split() if w not in _STOP]
    if len(words) < k:
        return {_h(" ".join(words))} if words else set()
    return {_h(" ".join(words[i : i + k])) for i in range(len(words) - k + 1)}


def signature(text: str) -> tuple[int, ...]:
    sh = shingles(text)
    if not sh:
        return ()
    return tuple(min(((a * x + b) % _PRIME) & _MASK for x in sh) for a, b in _COEF)


def similarity(a: tuple[int, ...], b: tuple[int, ...]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    return sum(x == y for x, y in zip(a, b)) / len(a)
