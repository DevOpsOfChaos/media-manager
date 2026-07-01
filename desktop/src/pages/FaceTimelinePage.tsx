// desktop/src/pages/FaceTimelinePage.tsx
// Complete rewrite — split panel: person selector left + month-grouped timeline right

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/EmptyState"
import { PageHeader } from "@/components/layout/PageHeader"
import {
  peopleCatalogList,
  type PersonEntry,
  type CatalogListResponse,
} from "@/lib/tauri-bridge"
import { convertFileSrc } from "@tauri-apps/api/core"
import { FolderOpen, GitMerge, ImageOff, Loader2, Pencil, User, Users } from "lucide-react"

// ── Constants ─────────────────────────────────────────────────────────────────

const TILE     = 160
const GAP      = 4
const HEADER_H = 40

const cols = (w: number) => Math.max(2, Math.floor((w + GAP) / (TILE + GAP)))

// ── Types ─────────────────────────────────────────────────────────────────────

interface MonthGroup {
  label: string
  count: number
  paths: string[]
}

type VRow =
  | { type: "header"; label: string; count: number }
  | { type: "tiles"; paths: string[] }

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Group face crop paths by month, preferring the bridge-provided capture
 *  date (photo_dates[i]) and falling back to a "YYYY-MM" guess parsed from
 *  the filename/path when the bridge has no date for that entry. */
function buildMonthGroups(
  t: (en: string, de: string) => string,
  paths: string[],
  dates?: string[],
): MonthGroup[] {
  const map = new Map<string, string[]>()
  paths.forEach((p, i) => {
    const bridgeDate = dates?.[i]
    let key: string
    if (bridgeDate) {
      key = bridgeDate.slice(0, 7)
    } else {
      const m = p.match(/(\d{4})[_\-\/\\](\d{2})/)
      key = m ? `${m[1]}-${m[2]}` : "unknown"
    }
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(p)
  })
  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([key, ps]) => {
      const label =
        key === "unknown"
          ? t("Unknown date", "Unbekanntes Datum")
          : new Date(`${key}-01`).toLocaleDateString(undefined, {
              month: "long",
              year: "numeric",
            })
      return { label, count: ps.length, paths: ps }
    })
}

function buildRows(groups: MonthGroup[], numCols: number): VRow[] {
  const rows: VRow[] = []
  for (const g of groups) {
    rows.push({ type: "header", label: g.label, count: g.count })
    for (let i = 0; i < g.paths.length; i += numCols) {
      rows.push({ type: "tiles", paths: g.paths.slice(i, i + numCols) })
    }
  }
  return rows
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function FaceTimelinePage() {
  const t = useT()
  const [catalogPath] = useState(
    () => localStorage.getItem("people_catalog_path") || "",
  )
  const [catalog,    setCatalog]    = useState<CatalogListResponse | null>(null)
  const [loading,    setLoading]    = useState(false)
  const [search,     setSearch]     = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const loadCatalog = useCallback(async () => {
    if (!catalogPath) return
    setLoading(true)
    try {
      const data = await peopleCatalogList({ catalog_path: catalogPath })
      setCatalog(data)
      // Auto-select first named person with photos
      if (!selectedId) {
        const first = data.people.find(p => p.face_count > 0 && p.name !== "unknown")
        if (first) setSelectedId(first.person_id)
      }
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }, [catalogPath, selectedId])

  useEffect(() => { loadCatalog() }, [loadCatalog])

  const filteredPeople = useMemo(() => {
    if (!catalog) return []
    const q = search.trim().toLowerCase()
    return catalog.people
      .filter(p => p.face_count > 0 && (!q || p.name.toLowerCase().includes(q)))
      .sort((a, b) => b.face_count - a.face_count)
  }, [catalog, search])

  const selectedPerson = catalog?.people.find(p => p.person_id === selectedId) ?? null

  // ── Virtualizer for the timeline ──────────────────────────────────────────

  const contentRef = useRef<HTMLDivElement>(null)
  const [contentWidth, setContentWidth] = useState(900)
  useEffect(() => {
    const obs = new ResizeObserver(([e]) =>
      setContentWidth(e.contentRect.width))
    if (contentRef.current) obs.observe(contentRef.current)
    return () => obs.disconnect()
  }, [])

  const numCols = cols(contentWidth - 44) // subtract px-5 (2×20px) + scrollbar
  const groups  = useMemo(
    () => (selectedPerson ? buildMonthGroups(t, selectedPerson.source_paths, selectedPerson.photo_dates) : []),
    [selectedPerson, t],
  )
  const rows = useMemo(() => buildRows(groups, numCols), [groups, numCols])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => contentRef.current,
    estimateSize: i => rows[i]?.type === "header" ? HEADER_H : TILE + GAP,
    overscan: 4,
  })

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 overflow-hidden">

      {/* ── Person selector ─────────────────────────────────────────── */}
      <aside className="w-64 flex-shrink-0 flex flex-col border-r border-border overflow-hidden">
        <div className="p-3 border-b border-border space-y-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
            {t("People", "Personen")}
          </p>
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t("Search people...", "Personen suchen...")}
            className="h-8 text-xs"
          />
        </div>

        <div className="flex-1 overflow-y-auto py-1">
          {loading && !catalog && (
            <div className="flex items-center justify-center py-8 gap-2 text-muted-foreground text-xs">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("Loading catalog…", "Lade Katalog…")}
            </div>
          )}

          {!catalogPath && !loading && (
            <div className="px-4 py-6 text-center space-y-2">
              <FolderOpen className="h-8 w-8 mx-auto text-muted-foreground/40" />
              <p className="text-xs text-muted-foreground">
                {t(
                  "Set a catalog path in People settings first.",
                  "Zuerst Katalog-Pfad in den Personen-Einstellungen festlegen.",
                )}
              </p>
            </div>
          )}

          {filteredPeople.map(person => (
            <PersonRow
              key={person.person_id}
              person={person}
              isSelected={person.person_id === selectedId}
              onSelect={() => setSelectedId(person.person_id)}
            />
          ))}

          {catalog && filteredPeople.length === 0 && catalogPath && (
            <p className="text-xs text-muted-foreground text-center px-4 py-6">
              {t("No people found.", "Keine Personen gefunden.")}
            </p>
          )}
        </div>
      </aside>

      {/* ── Timeline content ────────────────────────────────────────── */}
      <div className="flex flex-col flex-1 overflow-hidden">
        {selectedPerson ? (
          <>
            <PageHeader
              title={selectedPerson.name}
              subtitle={t(
                `${selectedPerson.face_count} photos · Chronological`,
                `${selectedPerson.face_count} Fotos · Chronologisch`,
              )}
            >
              <Button variant="outline" size="sm" className="gap-1.5 h-7 text-xs">
                <GitMerge className="h-3 w-3" />
                {t("Merge into…", "Zusammenführen…")}
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5 h-7 text-xs">
                <Pencil className="h-3 w-3" />
                {t("Rename", "Umbenennen")}
              </Button>
            </PageHeader>

            <div ref={contentRef} className="flex-1 overflow-auto px-5">
              {rows.length === 0 ? (
                <EmptyState
                  icon={ImageOff}
                  title={t("No photos", "Keine Fotos")}
                  description={t(
                    "No photos are linked to this person yet.",
                    "Dieser Person sind noch keine Fotos zugeordnet.",
                  )}
                />
              ) : (
                <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
                  {virtualizer.getVirtualItems().map(vItem => {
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
                            <h3 className="text-sm font-semibold text-muted-foreground">
                              {row.label}
                            </h3>
                            <Badge variant="outline" className="text-xs h-5 px-1.5">
                              {row.count}
                            </Badge>
                          </div>
                        ) : (
                          <div className="flex pt-1" style={{ gap: GAP }}>
                            {row.paths.map(path => (
                              <FaceTile key={path} path={path} size={TILE} />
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
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={Users}
              title={t("Select a person", "Person auswählen")}
              description={t(
                "Choose a person from the list to browse their photos chronologically.",
                "Person aus der Liste auswählen, um Fotos chronologisch zu durchsuchen.",
              )}
            />
          </div>
        )}
      </div>
    </div>
  )
}

// ── PersonRow ─────────────────────────────────────────────────────────────────

function PersonRow({
  person,
  isSelected,
  onSelect,
}: {
  person: PersonEntry
  isSelected: boolean
  onSelect: () => void
}) {
  const t = useT()
  return (
    <button
      onClick={onSelect}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-left rounded-lg mx-1 transition-colors ${
        isSelected
          ? "bg-primary/10 text-primary"
          : "hover:bg-muted/60 text-foreground"
      }`}
      style={{ width: "calc(100% - 8px)" }}
    >
      <FaceAvatar path={person.source_paths?.[0]} name={person.name} size={36} />
      <div className="flex-1 min-w-0">
        <p className={`text-sm truncate ${isSelected ? "font-medium" : ""}`}>
          {person.name}
        </p>
        <p className="text-xs text-muted-foreground">
          {person.face_count} {t("photos", "Fotos")}
        </p>
      </div>
    </button>
  )
}

// ── FaceAvatar ────────────────────────────────────────────────────────────────

function FaceAvatar({
  path,
  name,
  size,
}: {
  path?: string
  name: string
  size: number
}) {
  const [errored, setErrored] = useState(false)
  if (path && !errored) {
    return (
      <img
        src={convertFileSrc(path)}
        alt={name}
        className="rounded-full object-cover flex-shrink-0 bg-muted"
        style={{ width: size, height: size }}
        onError={() => setErrored(true)}
        loading="lazy"
        decoding="async"
      />
    )
  }
  return (
    <div
      className="rounded-full bg-muted flex items-center justify-center flex-shrink-0"
      style={{ width: size, height: size }}
    >
      <User className="h-4 w-4 text-muted-foreground/50" />
    </div>
  )
}

// ── FaceTile ──────────────────────────────────────────────────────────────────

function FaceTile({ path, size }: { path: string; size: number }) {
  const [errored, setErrored] = useState(false)
  const [hovered, setHovered] = useState(false)

  const filename   = path.split(/[\\/]/).pop() ?? ""
  const dateMatch  = filename.match(/\d{4}[-_]?\d{2}[-_]?\d{2}/)
  const dateLabel  = dateMatch
    ? dateMatch[0].replace(/[-_]/g, ".")
    : undefined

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
      {!errored ? (
        <img
          src={convertFileSrc(path)}
          alt={filename}
          className="w-full h-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => setErrored(true)}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-muted">
          <ImageOff className="h-6 w-6 text-muted-foreground/40" />
        </div>
      )}

      {/* Date overlay (always visible when date available, full on hover) */}
      {(dateLabel || hovered) && (
        <div
          className="absolute inset-x-0 bottom-0 transition-opacity duration-100 px-1.5 pb-1.5 pt-5"
          style={{ background: "linear-gradient(transparent, rgba(0,0,0,0.65))" }}
        >
          {dateLabel && (
            <p className="text-[10px] text-white/75 leading-tight">{dateLabel}</p>
          )}
        </div>
      )}
    </div>
  )
}
