"""Scene-similar duplicate detection via CNN embeddings (imagededup MobileNet).

Slower than pHash but catches same-scene shots taken milliseconds apart.
Threshold is cosine similarity (0.0-1.0); 0.9 is recommended default.
"""
from __future__ import annotations

import logging
from pathlib import Path

try:
    import numpy as np
except ImportError:  # ponytail: soft dep — real use needs `pip install numpy`
    np = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if na == 0 or nb == 0:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def _compute_embeddings(paths: list[Path]) -> dict[str, np.ndarray]:
    """Return {str_path: embedding_vector} using imagededup CNN encoder."""
    if np is None:
        logger.warning("numpy not installed; CNN duplicate scan unavailable")
        return {}
    try:
        from imagededup.methods import CNN
        encoder = CNN()
        result: dict[str, np.ndarray] = {}
        for path in paths:
            try:
                enc = encoder.encode_image(image_file=str(path))
                if enc is not None:
                    result[str(path)] = np.array(enc, dtype=np.float32)
            except Exception as exc:
                logger.debug("CNN encode failed for %s: %s", path, exc)
        return result
    except ImportError:
        logger.warning("imagededup not installed; CNN duplicate scan unavailable")
        return {}


def find_scene_duplicates(
    paths: list[Path],
    *,
    threshold: float = 0.9,
    progress_cb=None,
) -> list[list[Path]]:
    """Group paths into scene-similar clusters via CNN cosine similarity.

    Args:
        paths: image paths to compare
        threshold: minimum cosine similarity to consider duplicates (0.0-1.0)
        progress_cb: optional callable(done, total)

    Returns:
        List of groups with 2+ scene-similar paths.
    """
    if not paths:
        return []

    if progress_cb:
        progress_cb(0, len(paths))

    embeddings = _compute_embeddings(paths)

    if progress_cb:
        progress_cb(len(paths) // 2, len(paths))

    keys = list(embeddings.keys())
    parent: dict[str, str] = {k: k for k in keys}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i, k1 in enumerate(keys):
        for k2 in keys[i + 1:]:
            if _cosine(embeddings[k1], embeddings[k2]) >= threshold:
                r1, r2 = find(k1), find(k2)
                if r1 != r2:
                    parent[r2] = r1

    if progress_cb:
        progress_cb(len(paths), len(paths))

    clusters: dict[str, list[Path]] = {}
    for k in keys:
        root = find(k)
        clusters.setdefault(root, []).append(Path(k))

    return [g for g in clusters.values() if len(g) >= 2]
