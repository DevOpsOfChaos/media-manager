"""Trip catalog: GPS-based auto-suggestion + CRUD via MediaCache.

Auto-suggestion algorithm:
1. Read GPS + date from each photo's EXIF
2. Sort by date
3. Start new trip when date gap > day_gap OR distance > km_radius
4. Return trip candidates with name, date range, photo list
"""
from __future__ import annotations

import logging
import math
from datetime import datetime
from pathlib import Path

logger = logging.getLogger(__name__)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    R = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _read_gps_date(path: Path) -> dict | None:
    """Extract date + GPS from EXIF. Returns dict or None if unreadable."""
    try:
        from PIL import Image
        from PIL.ExifTags import TAGS, GPSTAGS

        img = Image.open(str(path))
        exif_data = img._getexif()
        if not exif_data:
            return None

        result: dict = {"date": None, "lat": None, "lon": None}

        for tag_id, value in exif_data.items():
            tag = TAGS.get(tag_id, tag_id)
            if tag == "DateTimeOriginal" and isinstance(value, str):
                try:
                    result["date"] = datetime.strptime(value, "%Y:%m:%d %H:%M:%S").date().isoformat()
                except ValueError:
                    pass
            if tag == "GPSInfo" and isinstance(value, dict):
                try:
                    def _to_deg(vals, ref):
                        d, m, s = (float(v) for v in vals)
                        deg = d + m / 60 + s / 3600
                        return -deg if ref in ("S", "W") else deg

                    gps = {GPSTAGS.get(k, k): v for k, v in value.items()}
                    result["lat"] = _to_deg(gps["GPSLatitude"], gps["GPSLatitudeRef"])
                    result["lon"] = _to_deg(gps["GPSLongitude"], gps["GPSLongitudeRef"])
                except Exception:
                    pass

        return result if result["date"] else None
    except Exception as exc:
        logger.debug("EXIF read failed for %s: %s", path, exc)
        return None


def suggest_trips(
    paths: list[Path],
    *,
    day_gap: int = 3,
    km_radius: float = 100.0,
) -> list[dict]:
    """Suggest trips by clustering photos by date proximity and GPS distance.

    Returns list of dicts: {name, start_date, end_date, photos: [str]}
    """
    if not paths:
        return []

    items: list[tuple[str, float | None, float | None, Path]] = []
    for path in paths:
        info = _read_gps_date(path)
        if info and info.get("date"):
            items.append((info["date"], info.get("lat"), info.get("lon"), path))

    if not items:
        return []

    items.sort(key=lambda x: x[0])

    clusters: list[list[tuple]] = [[items[0]]]

    for item in items[1:]:
        date_str, lat, lon, _ = item
        last_cluster = clusters[-1]
        last_date_str, last_lat, last_lon, _ = last_cluster[-1]

        try:
            d1 = datetime.strptime(last_date_str, "%Y-%m-%d")
            d2 = datetime.strptime(date_str, "%Y-%m-%d")
            date_diff = (d2 - d1).days
        except ValueError:
            date_diff = 999

        if date_diff > day_gap:
            clusters.append([item])
            continue

        if lat is not None and lon is not None and last_lat is not None and last_lon is not None:
            dist = _haversine_km(last_lat, last_lon, lat, lon)
            if dist > km_radius:
                clusters.append([item])
                continue

        last_cluster.append(item)

    result = []
    for cluster in clusters:
        dates = [c[0] for c in cluster]
        start, end = min(dates), max(dates)
        name = f"Trip {start[:7]}" if start[:7] == end[:7] else f"Trip {start} – {end}"
        result.append({
            "name": name,
            "start_date": start,
            "end_date": end,
            "photos": [str(c[3]) for c in cluster],
        })

    return result
