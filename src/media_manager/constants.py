from __future__ import annotations

from .media_formats import list_supported_media_extensions

MEDIA_EXTENSIONS = set(list_supported_media_extensions())

# ── Scanner ──────────────────────────────────────────────────────────
MAX_SCAN_DEPTH = 3
DEFAULT_BATCH_SIZE = 1000
LARGE_LIBRARY_THRESHOLD = 100_000
LARGE_BATCH_SIZE = 5000
PLANNER_CHUNK_SIZE = 10000

# ── Duplicates ───────────────────────────────────────────────────────
SAMPLE_SIZE = 64 * 1024
HASH_CHUNK_SIZE = 1024 * 1024
MAX_SIMILAR_IMAGES = 500
MAX_SIMILAR_PAIRS = 150_000

# ── Face Recognition ─────────────────────────────────────────────────
DEFAULT_TOLERANCE = 0.6
FACE_QUALITY_THRESHOLD = 0.3

# ── Bridge ───────────────────────────────────────────────────────────
MAX_PAGE_SIZE = 1000
LIBRARY_CACHE_TTL = 300
BRIDGE_ENTRY_LIMIT = 200

# ── UI ───────────────────────────────────────────────────────────────
TOAST_DURATION = 4000
DEBOUNCE_DELAY = 300

DATE_TAG_PRIORITY = [
    # Original capture tags. Grouped names come first because ExifTool can
    # expose the same short tag name from multiple metadata families.
    "EXIF:DateTimeOriginal",
    "DateTimeOriginal",
    "EXIF:SubSecDateTimeOriginal",
    "SubSecDateTimeOriginal",
    "XMP:DateTimeOriginal",
    "MakerNotes:DateTimeOriginal",
    "RIFF:DateTimeOriginal",
    # Creation tags from camera/image metadata.
    "EXIF:CreateDate",
    "CreateDate",
    "XMP:CreateDate",
    "EXIF:DateCreated",
    "DateCreated",
    "XMP:DateCreated",
    "IPTC:DateCreated",
    "EXIF:DigitalCreationDate",
    "DigitalCreationDate",
    "IPTC:DigitalCreationDate",
    # Video/container capture tags. These must beat File:* timestamps.
    "QuickTime:CreationDate",
    "QuickTime:CreateDate",
    "QuickTime:MediaCreateDate",
    "QuickTime:TrackCreateDate",
    "QuickTime:ContentCreateDate",
    "Keys:CreationDate",
    "ItemList:CreationDate",
    "CreationDate",
    "MediaCreateDate",
    "TrackCreateDate",
    "ContentCreateDate",
    "MediaDate",
    "EncodedDate",
    # Last-resort metadata/file timestamps. These are not capture dates.
    "ModifyDate",
    "File:FileModifyDate",
    "FileModifyDate",
    "File:FileCreateDate",
    "FileCreateDate",
]
