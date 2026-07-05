import { useState, useEffect } from "react"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FolderOpen, Smartphone, Camera, HardDrive, Clock } from "lucide-react"
import { libraryBrowsePaginated, type LibraryBrowsePaginatedResult } from "@/lib/tauri-bridge"
import { getDefaultSourceDir, saveSourceDir } from "@/lib/source-dir"

interface DetectedSource {
  type: "device" | "recent" | "favorite"
  label: string
  path: string
  info?: string
  icon: "phone" | "camera" | "drive" | "folder"
}

interface SourceDetectorProps {
  value: string
  onChange: (path: string) => void
  targetValue?: string
  onTargetChange?: (path: string) => void
  showTarget?: boolean
  autoFillSource?: boolean
  rememberSource?: boolean
}

export function SourceDetector({ value, onChange, targetValue, onTargetChange, showTarget = true, autoFillSource = true, rememberSource = true }: SourceDetectorProps) {
  const t = useT()
  const [sources, setSources] = useState<DetectedSource[]>([])
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    loadSuggestions()
  }, [])

  useEffect(() => {
    if (!autoFillSource) return
    if (value.trim()) return
    const defaultSource = getDefaultSourceDir()
    if (defaultSource) onChange(defaultSource)
  }, [autoFillSource, onChange, value])

  const loadSuggestions = async () => {
    if (scanning) return
    setScanning(true)
    setError(null)
    const items: DetectedSource[] = []

    try {
      const recent: string[] = JSON.parse(localStorage.getItem("recent_source_dirs") || "[]")
      for (const dir of recent.slice(0, 3)) {
        items.push({
          type: "recent", label: dir.split(/[\\/]/).pop() || dir,
          path: dir, info: t("Recently used", "Kürzlich genutzt"), icon: "folder"
        })
      }
    } catch {
      setError(t("Recent source suggestions could not be loaded.", "Letzte Quellvorschläge konnten nicht geladen werden."))
    }

    const defaultSource = getDefaultSourceDir()
    if (defaultSource && !items.some(item => item.path === defaultSource)) {
      items.push({
        type: "favorite",
        label: t("Default source", "Standardquelle"),
        path: defaultSource,
        info: t("Saved in settings", "In Einstellungen gespeichert"),
        icon: "folder",
      })
    }

    try {
      const drives = ['D:\\', 'E:\\', 'F:\\', 'G:\\']
      for (const drive of drives) {
        try {
          const r: LibraryBrowsePaginatedResult | null = await libraryBrowsePaginated({
            root_dir: drive + 'DCIM',
            page: 0, page_size: 1, max_depth: 1,
          }).catch(() => null)
          if (r && r.file_count > 0) {
            items.push({
              type: "device",
              label: `DCIM (${drive})`,
              path: drive + 'DCIM',
              info: `${r.file_count} ${t("files", "Dateien")}`,
              icon: "camera"
            })
          }
        } catch {
          // Drive is not present or not readable.
        }
      }
    } catch (e) {
      setError(String(e).split("\n")[0].slice(0, 200))
    }

    setSources(items)
    setScanning(false)
  }

  const chooseSource = (path: string, remember = true) => {
    onChange(path)
    if (rememberSource) saveSourceDir(path, remember)
  }

  const chooseTarget = (path: string) => {
    onTargetChange?.(path)
  }

  const browseFolder = async (target: "source" | "target") => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog")
      const selected = await open({ directory: true })
      const dir = Array.isArray(selected) ? selected[0] : selected
      if (dir && typeof dir === "string") {
        if (target === "source") chooseSource(dir)
        else chooseTarget(dir)
      }
    } catch {
      setError(t("Folder picker is not available in this runtime.", "Die Ordnerauswahl ist in dieser Laufzeit nicht verfügbar."))
    }
  }

  const iconMap = { phone: Smartphone, camera: Camera, drive: HardDrive, folder: FolderOpen }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{t("Suggested sources", "Vorgeschlagene Quellen")}</p>
        {sources.length > 0 ? (
          <div className="space-y-1">
            {sources.map((s, i) => {
              const Icon = iconMap[s.icon]
              return (
                <button key={i} onClick={() => chooseSource(s.path)}
                  className={`w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-colors ${
                    value === s.path ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/30'
                  }`}>
                  <Icon className="h-5 w-5 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{s.label}</p>
                    <p className="text-[10px] text-muted-foreground">{s.path} {s.info && `· ${s.info}`}</p>
                  </div>
                  {value === s.path && <div className="w-3 h-3 rounded-full bg-primary shrink-0" />}
                </button>
              )
            })}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
            {scanning
              ? t("Scanning recent folders and removable drives...", "Suche letzte Ordner und Wechsellaufwerke...")
              : t("No suggestions found yet. Use Browse or type a path manually.", "Noch keine Vorschläge gefunden. Nutze Durchsuchen oder gib einen Pfad manuell ein.")}
          </p>
        )}
        <button onClick={loadSuggestions} disabled={scanning} className="text-[10px] text-muted-foreground hover:text-foreground disabled:opacity-50">
          <Clock className="h-3 w-3 inline mr-1" /> {scanning ? t("Scanning...", "Suche...") : t("Refresh", "Aktualisieren")}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="space-y-2">
        <label className="text-sm font-medium">{t("Source directory", "Quellverzeichnis")}</label>
        <div className="flex gap-2">
          <Input
            value={value}
            onChange={e => chooseSource(e.target.value, false)}
            placeholder={t("Select or type source directory", "Quellverzeichnis auswählen oder eingeben")}
            className="text-sm"
          />
          <Button variant="outline" size="icon" onClick={() => browseFolder("source")}><FolderOpen className="h-4 w-4" /></Button>
        </div>
      </div>

      {showTarget && (
        <div className="space-y-2">
          <label className="text-sm font-medium">{t("Target directory", "Zielverzeichnis")}</label>
          <div className="flex gap-2">
            <Input
              value={targetValue || ""}
              onChange={e => chooseTarget(e.target.value)}
              placeholder={t("Select or type target directory", "Zielverzeichnis auswählen oder eingeben")}
              className="text-sm"
            />
            <Button variant="outline" size="icon" onClick={() => browseFolder("target")}><FolderOpen className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
    </div>
  )
}
