# Media Manager Rebuild Design
**Date:** 2026-06-29  
**Approach:** Incremental (Option A) — keep Tauri + React + Python stack, upgrade core features, redesign UI

---

## Scope

Rebuild media-manager on the existing Tauri/React/Python foundation with:
- Upgraded face recognition (InsightFace replacing dlib)
- Three-mode duplicate detection (exact / near-duplicate / scene-similar)
- GPS-based trip auto-detection + manual trip management
- Apple Photos-style UI redesign
- Performance architecture for 100k+ file libraries

Out of scope: cloud sync, AI/ML cloud services, Qt UI (deleted 750 dead files).

---

## 1. Backend Upgrades

### 1.1 Face Recognition → InsightFace

Replace `dlib` + `face-recognition-models` with `insightface` (buffalo_l model).

**Dependencies:**
```toml
insightface>=0.7.3
onnxruntime>=1.17          # CPU (universal)
onnxruntime-gpu>=1.17      # GPU (optional, auto-detected at runtime)
```

**Behavior:**
- At startup: detect CUDA → load `onnxruntime-gpu`; else fall back to `onnxruntime` (CPU)
- Model: `buffalo_l` — 512-dim embeddings, state-of-the-art accuracy
- Batch inference: 32 images per pass
- Embeddings stored in SQLite cache — never recomputed for already-processed files
- Cosine similarity threshold for matching: 0.4 (configurable in settings)

**Migration:** existing dlib embeddings invalidated on first run; full re-scan triggered automatically.

### 1.2 Duplicate Detection — 3 Modes

| Mode | Library | What it catches | Speed (100k) |
|------|---------|-----------------|--------------|
| Exact | SHA256 (stdlib) | Identical bytes | ~1 min |
| Near-duplicate | `imagehash` (pHash + dHash) | Cropped, resized, format-converted | ~5 min |
| Scene-similar | `imagededup` CNN | Same moment, different shots | ~20-40 min CPU / ~5 min GPU |

**UI flow:** user picks mode(s) before scan. Modes stack (exact always runs first).  
Results grouped: each duplicate group shows all candidates with auto-recommendation (keep highest resolution + best quality score).

**Dependencies:**
```toml
imagehash>=4.3
imagededup>=0.3
```

### 1.3 Trip Detection

**Auto-detection from GPS:**
- Read GPS EXIF coords via ExifTool (already integrated)
- Cluster photos: same trip if `Δtime < 3 days` AND `Δdistance < 100 km` (both configurable)
- Distance: Haversine formula (no external dependency)
- Output: list of trip candidates → user confirms or dismisses each

**Manual trips:**
- Create trip with name + date range
- Assign photos by date range or individual selection
- Edit name, cover photo, date range

**Storage:** SQLite table `trips` (id, name, start_date, end_date, cover_path, created_at) + `trip_photos` join table.

### 1.4 Image Processing

No new framework. Keep:
- **Pillow** — image ops, thumbnail generation
- **OpenCV** — preprocessing for face detection
- **ExifTool** — metadata read/write

Thumbnail cache: 240px JPEG on disk, path stored in SQLite. Generated lazily on first view.

---

## 2. Performance Architecture (100k+ files)

### 2.1 Database-First

All file metadata flows through SQLite cache. Schema indexes on:
- `path` (unique)
- `mtime` + `size` (change detection)
- `file_hash` (exact dedup)
- `phash` (near-dedup lookup)
- `person_id` (face filter)
- `trip_id` (trip filter)

### 2.2 Incremental Processing Pipeline

```
Scan (mtime/size delta)
  → Hash (skip if hash cached)
    → Thumbnail (skip if thumb cached)
      → Face Embed (skip if embed cached)
        → pHash (skip if phash cached)
```

Each stage runs as an independent background job. Resumable after interruption.

### 2.3 Parallelization

- File scanning + hashing: `ThreadPoolExecutor` (I/O-bound, 8 workers)
- Face embedding: InsightFace batch API (32 imgs/batch)
- CNN duplicate embeddings: `imagededup` batch processing
- All jobs: cancellable, report progress to frontend via existing progress bridge

### 2.4 Frontend: Virtual Scrolling

React renders only visible thumbnails. Library of 100k photos → TanStack Virtual (`@tanstack/react-virtual`).  
Thumbnails: lazy load on scroll, 240px cached JPEG from disk.

**Performance targets:**
- App startup: < 2s (load from cache, no rescan)
- Full initial scan (100k files): 20-40 min CPU / 5-10 min GPU (background, app usable)
- Incremental scan (new files only): < 30s
- Filter/search: < 200ms (all SQLite queries)

---

## 3. UI Design — Apple Photos Style

### 3.1 Design Tokens

- **Background:** white / `zinc-50` (light default), `zinc-950` dark mode
- **Surface:** white cards, `1px zinc-200` borders
- **Accent:** `blue-500` (system blue)
- **Font:** system font stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI'`)
- **Radius:** `rounded-xl` (12px) for cards, `rounded-full` for avatars
- **Shadows:** very subtle (`shadow-sm`), no heavy drop shadows

### 3.2 Sidebar

Slim left sidebar (56px collapsed / 200px expanded). 7 items:

```
📷 Bibliothek
👥 Personen  
✈️  Trips
📁 Organisieren
🔍 Duplikate
✏️  Umbenennen
⚙️  Einstellungen
```

Icon + label, no sub-menus. Active item: blue left border + light blue background.

### 3.3 Pages

**Bibliothek (home)**
- Chronological photo grid grouped by month ("Juni 2024", "Mai 2024")
- 200px thumbnails, 4px gap, no borders
- Hover: subtle scale(1.02) + date tooltip
- Top bar: filter chips (Person, Trip, Datum-Range, Sterne, Dateityp)
- Select mode: checkbox on hover, batch action bar slides up from bottom

**Personen**
- Large avatar grid (120px circles), name below
- Unbekannte Gesichter: separate section "Unbenannt (42)"
- Click person → filtered Library view
- Name edit: click name inline

**Trips**
- Card grid: cover photo (16:9), trip name, date range, photo count
- Click → Trip Detail: full-width timeline + mini map (Leaflet, offline tiles or OpenStreetMap)
- "Neuer Trip" FAB (floating action button, bottom right)
- Auto-detected trip candidates shown as "Vorschläge" banner

**Duplikate**
- Group cards: show all duplicates side-by-side
- Auto-recommendation chip: "Behalte: IMG_4521.jpg (höchste Auflösung)"
- One-click accept recommendation; or manually pick keeper
- Batch: "Alle Empfehlungen übernehmen"

**Organisieren / Umbenennen**
- Keep existing wizard UX, apply new visual tokens
- Step indicator: pills, not numbers

**Einstellungen**
- Two-column layout: category list left, settings right
- Sections: Bibliothek, Gesichtserkennung, Duplikate, Trips, Sprache, Darstellung

### 3.4 Localization

Keep existing DE/EN `useT()` pattern. All new strings added in both languages.

---

## 4. Dependencies Summary

### Python additions
```toml
insightface>=0.7.3
onnxruntime>=1.17
imagehash>=4.3
imagededup>=0.3
```
Optional (GPU):
```toml
onnxruntime-gpu>=1.17
```

### Frontend additions
```json
"@tanstack/react-virtual": "^3.x"
```
Map (trips):
```json
"leaflet": "^1.x",
"react-leaflet": "^4.x"
```

---

## 5. What is NOT changing

- Tauri v2 Rust shell — untouched
- Python bridge architecture (JSON stdin/stdout) — untouched  
- Existing organizer, renamer, scanner core modules — kept, not rewritten
- ExifTool integration — kept
- SQLite cache structure — extended, not replaced
- i18n pattern (`useT`) — kept
- shadcn/ui component library — kept, restyled
