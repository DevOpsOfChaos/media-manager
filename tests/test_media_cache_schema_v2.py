from __future__ import annotations

from media_manager.core.media_cache import MediaCache


def test_phash_roundtrip(tmp_path):
    db = MediaCache(db_path=tmp_path / "test.db")
    db._ensure_schema()
    db.set_phash("/some/file.jpg", "abc123def456")
    assert db.get_phash("/some/file.jpg") == "abc123def456"
    assert db.get_phash("/missing.jpg") is None


def test_thumb_roundtrip(tmp_path):
    db = MediaCache(db_path=tmp_path / "test.db")
    db._ensure_schema()
    db.set_thumb("/some/file.jpg", "/cache/thumbs/ab/abcdef.jpg")
    assert db.get_thumb("/some/file.jpg") == "/cache/thumbs/ab/abcdef.jpg"


def test_trip_crud(tmp_path):
    db = MediaCache(db_path=tmp_path / "test.db")
    db._ensure_schema()
    tid = db.create_trip("Italy 2024", "2024-06-01", "2024-06-14", "/photos/a.jpg")
    assert isinstance(tid, int)
    trips = db.list_trips()
    assert len(trips) == 1
    assert trips[0]["name"] == "Italy 2024"
    db.update_trip(tid, name="Toscana 2024")
    assert db.list_trips()[0]["name"] == "Toscana 2024"
    db.delete_trip(tid)
    assert db.list_trips() == []


def test_trip_photos(tmp_path):
    db = MediaCache(db_path=tmp_path / "test.db")
    db._ensure_schema()
    tid = db.create_trip("Spain", "2024-08-01", "2024-08-10", None)
    db.add_photo_to_trip(tid, "/photos/beach.jpg")
    db.add_photo_to_trip(tid, "/photos/sunset.jpg")
    photos = db.get_trip_photos(tid)
    assert set(photos) == {"/photos/beach.jpg", "/photos/sunset.jpg"}
    # idempotency: adding same photo twice yields one entry
    db.add_photo_to_trip(tid, "/photos/beach.jpg")
    photos2 = db.get_trip_photos(tid)
    assert len(photos2) == 2  # still 2, not 3

    # cascade: deleting trip removes photos
    db.delete_trip(tid)
    assert db.get_trip_photos(tid) == []
