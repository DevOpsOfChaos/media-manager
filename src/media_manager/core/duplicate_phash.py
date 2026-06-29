"""Near-duplicate detection via perceptual hashing (pHash).

Hamming distance threshold controls sensitivity:
- 0: identical hash
- 8: typical near-duplicates (crops, resizes, format changes)
- 16: similar scenes
"""
from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)

try:
    import imagehash
    from PIL import Image
except ImportError:  # ponytail: soft dep — tests mock these; real use needs `pip install imagehash`
    imagehash = None  # type: ignore[assignment]
    Image = None  # type: ignore[assignment]


def compute_phash(image_path: Path) -> str | None:
    """Compute perceptual hash of image. Returns hex string or None on error."""
    try:
        img = Image.open(str(image_path)).convert("RGB")
        return str(imagehash.phash(img))
    except Exception as exc:
        logger.debug("phash failed for %s: %s", image_path, exc)
        return None


def _hamming(a: str, b: str) -> int:
    """Hamming distance between two hex-encoded perceptual hashes."""
    try:
        return imagehash.hex_to_hash(a) - imagehash.hex_to_hash(b)
    except Exception:
        return 999


def find_near_duplicates(
    paths: list[Path],
    *,
    threshold: int = 8,
    progress_cb=None,
) -> list[list[Path]]:
    """Group paths into near-duplicate clusters using pHash hamming distance.

    Returns list of groups; each group has 2+ near-duplicate paths.
    Paths with compute errors are silently skipped.
    """
    if not paths:
        return []

    hashes: dict[Path, str] = {}
    for i, path in enumerate(paths):
        h = compute_phash(path)
        if h is not None:
            hashes[path] = h
        if progress_cb:
            progress_cb(i + 1, len(paths))

    # ponytail: O(n²) pairwise compare — fine up to ~10k images; chunked scan if throughput matters
    parent: dict[Path, Path] = {p: p for p in hashes}

    def find(x: Path) -> Path:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    hashed_paths = list(hashes.keys())
    for i, p1 in enumerate(hashed_paths):
        for p2 in hashed_paths[i + 1:]:
            if _hamming(hashes[p1], hashes[p2]) <= threshold:
                r1, r2 = find(p1), find(p2)
                if r1 != r2:
                    parent[r2] = r1

    clusters: dict[Path, list[Path]] = {}
    for p in hashed_paths:
        root = find(p)
        clusters.setdefault(root, []).append(p)

    return [group for group in clusters.values() if len(group) >= 2]
