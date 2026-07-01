// desktop/src/pages/LibraryPage.tsx
// Drop-in replacement — wires month-grouped virtualised grid

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { convertFileSrc } from "@tauri-apps/api/core"
import { useT } from "@/lib/i18n"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/EmptyState"
import { isTauriAppAvailable, libraryBrowsePaginated, type LibraryBrowsePaginatedResult } from "@/lib/tauri-bridge"
import { ImageIcon, ScanSearch, Star } from "lucide-react"

// ── Types ───────────────────────────────────────────────────────────────────

export interface PhotoItem {
  path: string
  date: string     // ISO "YYYY-MM-DD"
  thumb?: string   // data URL or convertFileSrc URL
  starred?: boolean
  type?: "JPEG" | "RAW" | "PNG" | "HEIC" | "VIDEO"
}

export interface MonthGroup {
  label: string    // e.g. "June 2025" / "Juni 2025"
  count: number
  photos: PhotoItem[]
}

// ── Constants ────────────────────────────────────────────────────────────────

const THUMB_SIZE = 200
const GAP        = 4
const HEADER_H   = 40

const cols = (containerWidth: number) =>
  Math.max(2, Math.floor((containerWidth + GAP) / (THUMB_SIZE + GAP)))

function photoType(file: LibraryBrowsePaginatedResult["files"][number]): PhotoItem["type"] {
  if (file.category === "video") return "VIDEO"
  if (file.category === "raw") return "RAW"
  const suffix = file.suffix.toLowerCase()
  if (suffix === ".png") return "PNG"
  if (suffix === ".heic" || suffix === ".heif") return "HEIC"
  return "JPEG"
}

function monthLabel(date: string) {
  return new Date(date).toLocaleDateString(undefined, { month: "long", year: "numeric" })
}

function groupFiles(files: LibraryBrowsePaginatedResult["files"]): MonthGroup[] {
  const groups = new Map<string, PhotoItem[]>()
  for (const file of files) {
    const date = file.modified || new Date().toISOString()
    const key = date.slice(0, 7)
    const items = groups.get(key) ?? []
    items.push({
      path: file.path,
      date,
      thumb: convertFileSrc(file.path),
      type: photoType(file),
    })
    groups.set(key, items)
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([, photos]) => ({ label: monthLabel(photos[0].date), count: photos.length, photos }))
}

// ── Row types for virtualizer ────────────────────────────────────────────────

type VRow =
  | { type: "header"; label: string; count: number }
  | { type: "photos"; items: PhotoItem[] }

// ── Page ─────────────────────────────────────────────────────────────────────

export default function LibraryPage() {
  const t = useT()
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(800)
  const [groups, setGroups]   = useState<MonthGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [search,  setSearch]  = useState("")
  const [error, setError] = useState<string | null>(null)
  const [sourceDir] = useState(() =>
    localStorage.getItem("default_source_dir") || localStorage.getItem("library_root") || ""
  )

  // Track container width for responsive grid
  useEffect(() => {
    const obs = new ResizeObserver(([entry]) =>
      setContainerWidth(entry.contentRect.width))
    if (containerRef.current) obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [])

  const loadGroups = useCallback(async () => {
    if (!sourceDir || !isTauriAppAvailable()) {
      setGroups([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const result = await libraryBrowsePaginated({ root_dir: sourceDir, page: 1, page_size: 1000 })
      setGroups(groupFiles(result.files))
    } catch (err) {
      setError(String(err))
    } finally {
      setLoading(false)
    }
  }, [sourceDir])

  useEffect(() => { loadGroups() }, [loadGroups])

  // ── Filtering ──────────────────────────────────────────────────────────────

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return groups
    return groups
      .map(g => ({ ...g, photos: g.photos.filter(p => p.path.toLowerCase().includes(q)) }))
      .filter(g => g.photos.length > 0 || g.label.toLowerCase().includes(q))
  }, [groups, search])

  // ── Virtualizer rows ───────────────────────────────────────────────────────

  const numCols = cols(containerWidth)

  const rows = useMemo<VRow[]>(() => {
    const result: VRow[] = []
    for (const group of filteredGroups) {
      result.push({ type: "header", label: group.label, count: group.count })
      for (let i = 0; i < group.photos.length; i += numCols) {
        result.push({ type: "photos", items: group.photos.slice(i, i + numCols) })
      }
    }
    return result
  }, [filteredGroups, numCols])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => containerRef.current,
    estimateSize: (i) => rows[i]?.type === "header" ? HEADER_H : THUMB_SIZE + GAP,
    overscan: 5,
  })

  const totalPhotos = useMemo(() =>
    groups.reduce((s, g) => s + g.count, 0), [groups])

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
      <PageHeader
        title={t("Library", "Bibliothek")}
        subtitle={
          totalPhotos > 0
            ? t(`${totalPhotos.toLocaleString()} photos`, `${totalPhotos.toLocaleString()} Fotos`)
            : undefined
        }
      >
        <div className="flex items-center gap-2">
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t("Search library...", "Bibliothek durchsuchen...")}
            className="h-8 w-44 text-xs"
          />
          <Button size="sm" onClick={loadGroups} disabled={loading} className="gap-1.5 h-8">
            <ScanSearch className="h-3.5 w-3.5" />
            {loading
              ? t("Scanning...", "Scanne...")
              : t("Scan Library", "Bibliothek scannen")}
          </Button>
        </div>
      </PageHeader>

      <div ref={containerRef} className="flex-1 overflow-auto">
        {error ? (
          <EmptyState
            icon={ImageIcon}
            title={t("Library scan failed", "Bibliothek-Scan fehlgeschlagen")}
            description={error}
            action={<Button size="sm" onClick={loadGroups}>{t("Try again", "Erneut versuchen")}</Button>}
          />
        ) : groups.length === 0 && !loading ? (
          <EmptyState
            icon={ImageIcon}
            title={t("Library is empty", "Bibliothek ist leer")}
            description={t(
              sourceDir
                ? "No media files were found in the configured source directory."
                : "Set a source directory in Settings and scan your library to see photos here.",
              sourceDir
                ? "Im konfigurierten Quellverzeichnis wurden keine Mediendateien gefunden."
                : "Quellverzeichnis in den Einstellungen festlegen und Bibliothek scannen."
            )}
            action={
              <Button size="sm" onClick={loadGroups} disabled={!sourceDir}>
                <ScanSearch className="h-3.5 w-3.5 mr-1" />
                {t("Scan now", "Jetzt scannen")}
              </Button>
            }
          />
        ) : (
          <div className="px-4" style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
            {virtualizer.getVirtualItems().map((vItem) => {
              const row = rows[vItem.index]
              return (
                <div
                  key={vItem.key}
                  style={{
                    position: "absolute",
                    top: vItem.start,
                    left: 0,
                    width: "100%",
                    height: vItem.size,
                  }}
                >
                  {row.type === "header" ? (
                    <div className="flex items-center gap-2.5 h-10 bg-background sticky top-0 z-10 border-b border-border/50">
                      <h2 className="text-sm font-semibold text-muted-foreground">
                        {row.label}
                      </h2>
                      <Badge variant="outline" className="text-xs h-5 px-1.5">
                        {row.count}
                      </Badge>
                    </div>
                  ) : (
                    <div className="flex pt-1" style={{ gap: GAP }}>
                      {row.items.map((photo) => (
                        <PhotoTile key={photo.path} photo={photo} size={THUMB_SIZE} />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

// ── PhotoTile ─────────────────────────────────────────────────────────────────

function PhotoTile({ photo, size }: { photo: PhotoItem; size: number }) {
  const [hovered, setHovered] = useState(false)
  const filename = photo.path.split(/[\\/]/).pop() ?? photo.path

  return (
    <div
      className="thumb-card relative rounded overflow-hidden flex-shrink-0 cursor-pointer bg-muted"
      style={{ width: size, height: size }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      role="button"
      tabIndex={0}
      aria-label={filename}
    >
      {photo.thumb ? (
        <img
          src={photo.thumb}
          alt={filename}
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="w-full h-full bg-zinc-800 animate-pulse" />
      )}

      {/* Star badge top-right */}
      {photo.starred && (
        <div className="absolute top-1.5 right-1.5 z-10">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-status-warning drop-shadow" />
        </div>
      )}

      {/* Non-JPEG type badge top-left */}
      {photo.type && photo.type !== "JPEG" && (
        <div className="absolute top-1.5 left-1.5 z-10">
          <span className="text-[10px] font-semibold bg-black/60 text-white/80 px-1 py-0.5 rounded">
            {photo.type}
          </span>
        </div>
      )}

      {/* Filename overlay on hover */}
      <div
        className="absolute inset-x-0 bottom-0 transition-opacity duration-100 px-2 pb-1.5 pt-6"
        style={{
          opacity: hovered ? 1 : 0,
          background: "linear-gradient(transparent, rgba(0,0,0,0.72))",
        }}
      >
        <p className="text-[10px] text-white/90 truncate font-medium leading-tight">
          {filename}
        </p>
      </div>
    </div>
  )
}
