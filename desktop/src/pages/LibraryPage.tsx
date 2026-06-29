// desktop/src/pages/LibraryPage.tsx
import { useEffect, useRef, useState, useMemo } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useT } from "@/lib/i18n"
import { PageHeader } from "@/components/layout/PageHeader"

interface PhotoItem {
  path: string
  date: string  // ISO date "YYYY-MM-DD"
  thumb?: string
}

interface MonthGroup {
  label: string   // "June 2024" / "Juni 2024"
  photos: PhotoItem[]
}

const THUMB_SIZE = 200
const GAP = 4
const COLS = (containerWidth: number) => Math.max(2, Math.floor((containerWidth + GAP) / (THUMB_SIZE + GAP)))

export default function LibraryPage() {
  const t = useT()
  const containerRef = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(800)
  const [groups, setGroups] = useState<MonthGroup[]>([])

  // Resize observer
  useEffect(() => {
    const obs = new ResizeObserver(([entry]) => {
      setContainerWidth(entry.contentRect.width)
    })
    if (containerRef.current) obs.observe(containerRef.current)
    return () => obs.disconnect()
  }, [])

  // TODO: replace with real bridge call
  useEffect(() => {
    // Placeholder — wire to bridge_library scan result
    setGroups([])
  }, [])

  const cols = COLS(containerWidth)

  // Flatten groups into virtualizer rows: header row OR photo row (cols wide)
  const rows = useMemo(() => {
    const result: Array<{ type: "header"; label: string } | { type: "photos"; items: PhotoItem[] }> = []
    for (const group of groups) {
      result.push({ type: "header", label: group.label })
      for (let i = 0; i < group.photos.length; i += cols) {
        result.push({ type: "photos", items: group.photos.slice(i, i + cols) })
      }
    }
    return result
  }, [groups, cols])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => containerRef.current,
    estimateSize: (i) => rows[i]?.type === "header" ? 40 : THUMB_SIZE + GAP,
    overscan: 5,
  })

  return (
    <div className="flex flex-col h-screen">
      <PageHeader title={t("Library", "Bibliothek")} />
      <div ref={containerRef} className="flex-1 overflow-auto px-4">
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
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
                  <h2 className="text-sm font-semibold text-muted-foreground py-2 sticky top-0 bg-background">
                    {row.label}
                  </h2>
                ) : (
                  <div className="flex" style={{ gap: GAP }}>
                    {row.items.map((photo) => (
                      <div
                        key={photo.path}
                        className="thumb-card rounded-lg overflow-hidden bg-muted flex-shrink-0 cursor-pointer"
                        style={{ width: THUMB_SIZE, height: THUMB_SIZE }}
                      >
                        {photo.thumb ? (
                          <img
                            src={photo.thumb}
                            alt=""
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="w-full h-full bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {groups.length === 0 && (
          <div className="flex flex-col items-center justify-center h-64 text-muted-foreground">
            <p className="text-sm">{t("No photos yet. Add a library folder in Settings.", "Noch keine Fotos. Ordner in Einstellungen hinzufügen.")}</p>
          </div>
        )}
      </div>
    </div>
  )
}
