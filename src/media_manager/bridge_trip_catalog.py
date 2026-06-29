"""Trip catalog bridge: CRUD + GPS-suggestion for named trip collections.

Actions (passed as first CLI arg):
  list      — list all trips
  create    — create trip from stdin JSON {name, start_date, end_date, cover_path}
  update    — update trip from stdin JSON {trip_id, ...fields}
  delete    — delete trip from stdin JSON {trip_id}
  add_photo — add photo from stdin JSON {trip_id, photo_path}
  photos    — list photos for trip from stdin JSON {trip_id}
  suggest   — suggest trips from stdin JSON {paths: [...], day_gap?, km_radius?}
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from media_manager.bridge_base import emit as _emit, fail as _fail
from media_manager.core.media_cache import MediaCache


def _cache() -> MediaCache:
    c = MediaCache()
    c._ensure_schema()
    return c


def cmd_list() -> int:
    _emit({"trips": _cache().list_trips()})
    return 0


def cmd_create() -> int:
    payload = json.loads(sys.stdin.read())
    tid = _cache().create_trip(
        payload["name"],
        payload.get("start_date"),
        payload.get("end_date"),
        payload.get("cover_path"),
    )
    _emit({"trip_id": tid})
    return 0


def cmd_update() -> int:
    payload = json.loads(sys.stdin.read())
    trip_id = int(payload.pop("trip_id"))
    _cache().update_trip(trip_id, **payload)
    _emit({"ok": True})
    return 0


def cmd_delete() -> int:
    payload = json.loads(sys.stdin.read())
    _cache().delete_trip(int(payload["trip_id"]))
    _emit({"ok": True})
    return 0


def cmd_add_photo() -> int:
    payload = json.loads(sys.stdin.read())
    _cache().add_photo_to_trip(int(payload["trip_id"]), payload["photo_path"])
    _emit({"ok": True})
    return 0


def cmd_photos() -> int:
    payload = json.loads(sys.stdin.read())
    _emit({"photos": _cache().get_trip_photos(int(payload["trip_id"]))})
    return 0


def cmd_suggest() -> int:
    from media_manager.core.trip_catalog import suggest_trips
    payload = json.loads(sys.stdin.read())
    paths = [Path(p) for p in payload.get("paths", [])]
    trips = suggest_trips(
        paths,
        day_gap=int(payload.get("day_gap", 3)),
        km_radius=float(payload.get("km_radius", 100.0)),
    )
    _emit({"suggestions": trips})
    return 0


_COMMANDS = {
    "list": cmd_list, "create": cmd_create, "update": cmd_update,
    "delete": cmd_delete, "add_photo": cmd_add_photo,
    "photos": cmd_photos, "suggest": cmd_suggest,
}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="media_manager.bridge_trip_catalog")
    parser.add_argument("action", choices=list(_COMMANDS))
    args = parser.parse_args(argv or sys.argv[1:])
    try:
        return _COMMANDS[args.action]()
    except Exception as exc:
        return _fail(str(exc))


if __name__ == "__main__":
    raise SystemExit(main())
