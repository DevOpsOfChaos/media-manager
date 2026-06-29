from __future__ import annotations

from pathlib import Path
from unittest.mock import patch


def test_haversine_distance():
    from media_manager.core.trip_catalog import _haversine_km
    # Berlin to Munich ~504 km
    dist = _haversine_km(52.52, 13.41, 48.14, 11.58)
    assert 490 < dist < 520


def test_suggest_trips_groups_nearby_photos():
    from media_manager.core.trip_catalog import suggest_trips

    # Two clusters: Italy (June) and Spain (August)
    def mock_exif(path):
        data = {
            "/rome1.jpg":   {"date": "2024-06-01", "lat": 41.9, "lon": 12.5},
            "/rome2.jpg":   {"date": "2024-06-02", "lat": 41.9, "lon": 12.5},
            "/madrid1.jpg": {"date": "2024-08-10", "lat": 40.4, "lon": -3.7},
        }
        return data.get(path.as_posix())

    with patch("media_manager.core.trip_catalog._read_gps_date", side_effect=mock_exif):
        trips = suggest_trips(
            [Path("/rome1.jpg"), Path("/rome2.jpg"), Path("/madrid1.jpg")],
            day_gap=3,
            km_radius=100.0,
        )

    assert len(trips) == 2
    names = {t["name"] for t in trips}
    assert any("2024-06" in n for n in names)
    assert any("2024-08" in n for n in names)


def test_suggest_trips_no_gps_falls_back_to_date_only():
    from media_manager.core.trip_catalog import suggest_trips

    def mock_exif(path):
        # GPS missing, only date
        return {"date": "2024-06-01", "lat": None, "lon": None}

    with patch("media_manager.core.trip_catalog._read_gps_date", side_effect=mock_exif):
        trips = suggest_trips([Path("/a.jpg"), Path("/b.jpg")], day_gap=3, km_radius=100.0)

    assert len(trips) == 1


def test_suggest_trips_empty():
    from media_manager.core.trip_catalog import suggest_trips
    assert suggest_trips([]) == []
