"""SQLite cache for media file metadata — avoids full rescans on every operation."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

CACHE_DIR = Path.home() / ".media-manager"
CACHE_DB = CACHE_DIR / "media-cache.db"

IMG_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tiff", ".tif",
            ".heic", ".raw", ".cr2", ".cr3", ".nef", ".arw", ".dng"}
VID_EXTS = {".mp4", ".mov", ".avi", ".mkv", ".wmv", ".webm", ".mts", ".m2ts"}
MUS_EXTS = {".mp3", ".wav", ".flac", ".aac", ".ogg", ".wma", ".m4a"}
ALL_EXTS = IMG_EXTS | VID_EXTS | MUS_EXTS


def _kind(ext: str) -> str:
    if ext in IMG_EXTS:
        return "image"
    if ext in VID_EXTS:
        return "video"
    if ext in MUS_EXTS:
        return "music"
    return "other"


class MediaCache:
    """Thread-safe SQLite cache for media file metadata."""

    def __init__(self, db_path: Path | None = None):
        self._db_path = db_path or CACHE_DB
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        self._local = threading.local()
        self._sync_lock = threading.Lock()

    # ── connection management ──

    def _conn(self) -> sqlite3.Connection:
        if not hasattr(self._local, "conn") or self._local.conn is None:
            self._local.conn = sqlite3.connect(str(self._db_path))
            self._local.conn.execute("PRAGMA journal_mode=WAL")
            self._local.conn.execute("PRAGMA synchronous=NORMAL")
            self._local.conn.execute("PRAGMA cache_size=-8000")
            self._local.conn.execute("PRAGMA foreign_keys = ON")
            self._local.conn.row_factory = sqlite3.Row
        return self._local.conn

    def _ensure_schema(self) -> None:
        self._conn().executescript("""
            CREATE TABLE IF NOT EXISTS media_files (
                path TEXT PRIMARY KEY,
                source_root TEXT NOT NULL,
                relative_path TEXT NOT NULL,
                extension TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                mtime REAL NOT NULL,
                kind TEXT NOT NULL,
                date_taken TEXT,
                date_source TEXT,
                exif_json TEXT,
                last_seen TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_mf_root ON media_files(source_root);
            CREATE INDEX IF NOT EXISTS idx_mf_kind ON media_files(kind);
            CREATE INDEX IF NOT EXISTS idx_mf_date ON media_files(date_taken);
            CREATE INDEX IF NOT EXISTS idx_mf_mtime ON media_files(mtime, source_root);
            CREATE TABLE IF NOT EXISTS cache_meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        """)
        conn = self._conn()
        existing = {row[1] for row in conn.execute("PRAGMA table_info(media_files)")}
        if "phash" not in existing:
            conn.execute("ALTER TABLE media_files ADD COLUMN phash TEXT")
        if "thumb_path" not in existing:
            conn.execute("ALTER TABLE media_files ADD COLUMN thumb_path TEXT")
        conn.executescript("""
            CREATE INDEX IF NOT EXISTS idx_mf_phash ON media_files(phash) WHERE phash IS NOT NULL;

            CREATE TABLE IF NOT EXISTS trips (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                start_date TEXT,
                end_date TEXT,
                cover_path TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS trip_photos (
                trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
                photo_path TEXT NOT NULL,
                PRIMARY KEY (trip_id, photo_path)
            );
            CREATE INDEX IF NOT EXISTS idx_tp_trip ON trip_photos(trip_id);
        """)
        conn.commit()

    # ── sync: compare filesystem with cache ──

    def sync(self, source_roots: list[str], *, progress_cb=None, cancel_ev=None) -> dict:
        """Walk source directories and update cache. Returns change summary.
        Skips if another sync is already in progress (non-blocking)."""
        if not self._sync_lock.acquire(blocking=False):
            return {"total": 0, "new": 0, "changed": 0, "deleted": 0, "unchanged": 0, "skipped": True}
        try:
            self._ensure_schema()
            conn = self._conn()
            now = datetime.now(timezone.utc).isoformat()

            total_files = 0
            new_files = 0
            changed_files = 0
            deleted_files = 0

            # Load existing cache for these roots
            placeholders = ",".join("?" for _ in source_roots)
            cached: dict[str, tuple[int, float]] = {}
            for row in conn.execute(
                f"SELECT path, size_bytes, mtime FROM media_files WHERE source_root IN ({placeholders})",
                source_roots,
            ):
                cached[row[0]] = (row[1], row[2])

            cached_paths = set(cached.keys())
            seen_paths: set[str] = set()
            inserts: list[tuple] = []

            for source_root in source_roots:
                root = Path(source_root)
                if not root.exists():
                    continue
                for dirpath, dirnames, filenames in os.walk(root):
                    if cancel_ev and cancel_ev.is_set():
                        break
                    dirnames[:] = [d for d in dirnames if not d.startswith(".")]
                    for fname in filenames:
                        ext = os.path.splitext(fname)[1].lower()
                        if ext not in ALL_EXTS:
                            continue
                        full = os.path.join(dirpath, fname)
                        full_norm = os.path.normcase(full)
                        seen_paths.add(full_norm)
                        total_files += 1

                        try:
                            st = os.stat(full)
                        except OSError:
                            continue

                        if full_norm in cached:
                            prev_size, prev_mtime = cached[full_norm]
                            if st.st_size == prev_size and abs(st.st_mtime - prev_mtime) < 1.0:
                                continue
                            changed_files += 1
                        else:
                            new_files += 1

                        rel = os.path.relpath(full, source_root).replace("\\", "/")
                        inserts.append((
                            full_norm, source_root, rel, ext, st.st_size, st.st_mtime,
                            _kind(ext), None, None, None, now,
                        ))

            # Remove deleted files
            deleted = cached_paths - seen_paths
            deleted_files = len(deleted)
            if deleted:
                batch = list(deleted)
                for i in range(0, len(batch), 500):
                    chunk = batch[i:i + 500]
                    ph = ",".join("?" for _ in chunk)
                    conn.execute(f"DELETE FROM media_files WHERE path IN ({ph})", chunk)

            # Batch insert new and changed files
            if inserts:
                conn.executemany(
                    "INSERT OR REPLACE INTO media_files(path, source_root, relative_path, extension, size_bytes, mtime, kind, date_taken, date_source, exif_json, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    inserts,
                )

            conn.commit()
            return {
                "total": total_files,
                "new": new_files,
                "changed": changed_files,
                "deleted": deleted_files,
                "unchanged": total_files - new_files - changed_files,
            }
        finally:
            self._sync_lock.release()

    # ── stats ──

    def get_stats(self, source_roots: list[str]) -> dict[str, int]:
        """Return counts by kind for the given source roots."""
        self._ensure_schema()
        conn = self._conn()
        placeholders = ",".join("?" for _ in source_roots)
        stats = {"images": 0, "videos": 0, "music": 0, "subdirs": 0, "total": 0}
        for row in conn.execute(
            f"SELECT kind, COUNT(*) as cnt FROM media_files WHERE source_root IN ({placeholders}) GROUP BY kind",
            source_roots,
        ):
            kind = row[0]
            cnt = row[1]
            stats["total"] += cnt
            if kind == "image":
                stats["images"] = cnt
            elif kind == "video":
                stats["videos"] = cnt
            elif kind == "music":
                stats["music"] = cnt
        # Subdir count: distinct top-level dirs from relative_path
        if source_roots:
            row = conn.execute(
                f"SELECT COUNT(DISTINCT CASE WHEN instr(replace(relative_path, '\\', '/'), '/') > 0 THEN substr(replace(relative_path, '\\', '/'), 1, instr(replace(relative_path, '\\', '/'), '/') - 1) ELSE relative_path END) FROM media_files WHERE source_root IN ({placeholders})",
                source_roots,
            ).fetchone()
            stats["subdirs"] = row[0] if row else 0
        return stats

    # ── date resolution cache ──

    def get_unresolved(self, source_roots: list[str], limit: int = 0) -> list[str]:
        """Return paths that have no cached date_taken."""
        self._ensure_schema()
        placeholders = ",".join("?" for _ in source_roots)
        q = f"SELECT path FROM media_files WHERE source_root IN ({placeholders}) AND date_taken IS NULL"
        if limit > 0:
            q += f" LIMIT {limit}"
        return [row[0] for row in self._conn().execute(q, source_roots)]

    def get_resolved_dates(self, source_roots: list[str]) -> dict[str, str]:
        """Return {path: date_taken} for all files with cached dates."""
        self._ensure_schema()
        placeholders = ",".join("?" for _ in source_roots)
        result: dict[str, str] = {}
        for row in self._conn().execute(
            f"SELECT path, date_taken FROM media_files WHERE source_root IN ({placeholders}) AND date_taken IS NOT NULL",
            source_roots,
        ):
            result[row[0]] = row[1]
        return result

    def set_date(self, path: str, date_taken: str, date_source: str, exif_json: str | None = None) -> None:
        """Cache resolved date for a single file."""
        conn = self._conn()
        conn.execute(
            "UPDATE media_files SET date_taken=?, date_source=?, exif_json=? WHERE path=?",
            (date_taken, date_source, exif_json, os.path.normcase(path)),
        )
        conn.commit()

    def set_dates_batch(self, entries: list[tuple[str, str, str, str | None]]) -> None:
        """Cache resolved dates for multiple files. Each entry: (path, date_taken, date_source, exif_json)."""
        conn = self._conn()
        conn.executemany(
            "UPDATE media_files SET date_taken=?, date_source=?, exif_json=? WHERE path=?",
            [(date, source, exif, os.path.normcase(p)) for p, date, source, exif in entries],
        )
        conn.commit()

    def get_file_list(self, source_roots: list[str]) -> list[dict]:
        """Return all cached files with metadata for the given roots."""
        self._ensure_schema()
        placeholders = ",".join("?" for _ in source_roots)
        rows = self._conn().execute(
            f"SELECT path, source_root, relative_path, extension, size_bytes, kind, date_taken, date_source FROM media_files WHERE source_root IN ({placeholders}) ORDER BY path",
            source_roots,
        )
        return [dict(r) for r in rows]

    def get_scanned_files(self, source_roots: list[str]) -> list:
        """Return cached files as ScannedFile objects — instant, no filesystem walk."""
        from media_manager.core.scanner.models import ScannedFile

        self._ensure_schema()
        placeholders = ",".join("?" for _ in source_roots)
        rows = self._conn().execute(
            f"SELECT path, source_root, relative_path, extension, size_bytes FROM media_files WHERE source_root IN ({placeholders}) ORDER BY path",
            source_roots,
        )
        result: list = []
        for row in rows:
            result.append(ScannedFile(
                source_root=Path(row[1]),
                path=Path(row[0]),
                relative_path=Path(row[2].replace("/", os.sep)),
                extension=row[3],
                size_bytes=row[4],
            ))
        return result

    def build_scan_summary(self, source_roots: list[str]) -> object:
        """Build a ScanSummary-equivalent from cache — replaces scan_media_sources."""
        from media_manager.core.scanner.models import ScanSummary

        files = self.get_scanned_files(source_roots)
        missing = [r for r in source_roots if not Path(r).exists()]
        return ScanSummary(
            source_dirs=tuple(Path(r) for r in source_roots),
            files=files,
            missing_sources=[Path(m) for m in missing],
        )

    # ── scan result caching ──

    def get_cached_scan(self, root_dir: str) -> list[dict] | None:
        self._ensure_schema()
        root_norm = os.path.normcase(root_dir)
        conn = self._conn()
        row = conn.execute(
            "SELECT value FROM cache_meta WHERE key=?",
            (f"scan_root_mtime:{root_norm}",),
        ).fetchone()
        if not row:
            return None
        try:
            cached_mtime = float(row[0])
        except (ValueError, TypeError):
            return None
        try:
            actual_mtime = os.path.getmtime(root_dir)
        except OSError:
            return None
        if actual_mtime - cached_mtime > 1.0:
            return None
        rows = conn.execute(
            "SELECT path, source_root, relative_path, extension, size_bytes, kind, date_taken, date_source FROM media_files WHERE source_root=? ORDER BY path",
            (root_norm,),
        )
        return [dict(r) for r in rows]

    def cache_scan(self, root_dir: str, files: list[dict]) -> None:
        self._ensure_schema()
        root_norm = os.path.normcase(root_dir)
        conn = self._conn()
        now = datetime.now(timezone.utc).isoformat()
        try:
            root_mtime = os.path.getmtime(root_dir)
        except OSError:
            root_mtime = time.time()
        inserts: list[tuple] = []
        for f in files:
            path = f.get("path", "")
            rel = f.get("relative_path", os.path.relpath(path, root_dir) if path else "")
            inserts.append((
                os.path.normcase(path), root_norm, rel.replace("\\", "/"),
                f.get("extension", ""), f.get("size_bytes", 0), f.get("mtime", 0),
                f.get("kind", _kind(f.get("extension", ""))),
                f.get("date_taken"), f.get("date_source"), f.get("exif_json"), now,
            ))
        if inserts:
            conn.executemany(
                "INSERT OR REPLACE INTO media_files(path, source_root, relative_path, extension, size_bytes, mtime, kind, date_taken, date_source, exif_json, last_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                inserts,
            )
        conn.execute(
            "INSERT OR REPLACE INTO cache_meta(key,value) VALUES(?,?)",
            (f"scan_root_mtime:{root_norm}", str(root_mtime)),
        )
        conn.commit()

    # ── per-file EXIF caching ──

    def get_cached_exif(self, file_path: str) -> dict | None:
        self._ensure_schema()
        conn = self._conn()
        row = conn.execute(
            "SELECT exif_json, mtime, size_bytes FROM media_files WHERE path=?",
            (os.path.normcase(file_path),),
        ).fetchone()
        if not row or not row[0]:
            return None
        try:
            actual_st = os.stat(file_path)
        except OSError:
            return None
        if abs(row[1] - actual_st.st_mtime) >= 1.0 or row[2] != actual_st.st_size:
            return None
        try:
            return json.loads(row[0])
        except (json.JSONDecodeError, TypeError):
            return None

    def cache_exif(self, file_path: str, data: dict) -> None:
        self._ensure_schema()
        conn = self._conn()
        try:
            exif_json = json.dumps(data)
        except (TypeError, ValueError):
            return
        conn.execute(
            "UPDATE media_files SET exif_json=? WHERE path=?",
            (exif_json, os.path.normcase(file_path)),
        )
        conn.commit()

    # ── phash + thumbnail ──

    def set_phash(self, path: str, phash: str) -> None:
        conn = self._conn()
        # ponytail: stub insert so set_phash works even before a sync populates the row
        conn.execute(
            "INSERT OR IGNORE INTO media_files(path, source_root, relative_path, extension, size_bytes, mtime, kind, last_seen) VALUES(?,?,?,?,?,?,?,datetime('now'))",
            (path, "", "", "", 0, 0.0, "other"),
        )
        conn.execute("UPDATE media_files SET phash=? WHERE path=?", (phash, path))
        conn.commit()

    def get_phash(self, path: str) -> str | None:
        row = self._conn().execute(
            "SELECT phash FROM media_files WHERE path=?", (path,)
        ).fetchone()
        return row["phash"] if row else None

    def set_thumb(self, path: str, thumb_path: str) -> None:
        conn = self._conn()
        conn.execute(
            "INSERT OR IGNORE INTO media_files(path, source_root, relative_path, extension, size_bytes, mtime, kind, last_seen) VALUES(?,?,?,?,?,?,?,datetime('now'))",
            (path, "", "", "", 0, 0.0, "other"),
        )
        conn.execute("UPDATE media_files SET thumb_path=? WHERE path=?", (thumb_path, path))
        conn.commit()

    def get_thumb(self, path: str) -> str | None:
        row = self._conn().execute(
            "SELECT thumb_path FROM media_files WHERE path=?", (path,)
        ).fetchone()
        return row["thumb_path"] if row else None

    # ── trips ──

    def create_trip(self, name: str, start_date: str | None, end_date: str | None, cover_path: str | None) -> int:
        cur = self._conn().execute(
            "INSERT INTO trips(name, start_date, end_date, cover_path) VALUES(?,?,?,?)",
            (name, start_date, end_date, cover_path),
        )
        self._conn().commit()
        return cur.lastrowid  # type: ignore[return-value]

    def list_trips(self) -> list[dict]:
        rows = self._conn().execute(
            "SELECT id, name, start_date, end_date, cover_path, created_at, updated_at FROM trips ORDER BY start_date DESC"
        ).fetchall()
        return [dict(r) for r in rows]

    def update_trip(self, trip_id: int, **kwargs: object) -> None:
        allowed = {"name", "start_date", "end_date", "cover_path"}
        updates = {k: v for k, v in kwargs.items() if k in allowed}
        if not updates:
            return
        sets = ", ".join(f"{k}=?" for k in updates)
        vals = list(updates.values()) + [trip_id]
        self._conn().execute(
            f"UPDATE trips SET {sets}, updated_at=datetime('now') WHERE id=?", vals
        )
        self._conn().commit()

    def delete_trip(self, trip_id: int) -> None:
        self._conn().execute("DELETE FROM trips WHERE id=?", (trip_id,))
        self._conn().commit()

    def add_photo_to_trip(self, trip_id: int, photo_path: str) -> None:
        self._conn().execute(
            "INSERT OR IGNORE INTO trip_photos(trip_id, photo_path) VALUES(?,?)",
            (trip_id, photo_path),
        )
        self._conn().commit()

    def get_trip_photos(self, trip_id: int) -> list[str]:
        rows = self._conn().execute(
            "SELECT photo_path FROM trip_photos WHERE trip_id=?", (trip_id,)
        ).fetchall()
        return [r["photo_path"] for r in rows]

    def close(self) -> None:
        if hasattr(self._local, "conn") and self._local.conn:
            self._local.conn.close()
            self._local.conn = None

    # ── global singleton ──

    _instance: MediaCache | None = None

    @classmethod
    def get(cls) -> MediaCache:
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance
