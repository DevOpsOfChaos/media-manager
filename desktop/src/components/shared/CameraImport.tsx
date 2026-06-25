import { useState } from "react"
import { useT } from "@/lib/i18n"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Loader2, Camera, HardDrive, FolderOpen } from "lucide-react"
import { fileBatchCopy, libraryBrowsePaginated, organizeApply } from "@/lib/tauri-bridge"

interface SourcePreview {
  path: string
  file_count: number
  files: Array<{ name: string; size: number }>
}

const COPY_BATCH_SIZE = 100

export function CameraImport() {
  const t = useT()
  const [scanning, setScanning] = useState(false)
  const [sources, setSources] = useState<SourcePreview[]>([])
  const [targetDir, setTargetDir] = useState(() => localStorage.getItem("default_source_dir") || "")
  const [importing, setImporting] = useState(false)
  const [importProgress, setImportProgress] = useState(0)
  const [importLog, setImportLog] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [autoOrganize, setAutoOrganize] = useState(() => localStorage.getItem("auto_organize_after_import") === "true")

  const scanDrives = async () => {
    setScanning(true)
    setSources([])
    setError(null)
    const candidates = ["D:\\DCIM", "E:\\DCIM", "F:\\DCIM", "G:\\DCIM"]
    const foundSources: SourcePreview[] = []

    for (const root of candidates) {
      const r = await libraryBrowsePaginated({
        root_dir: root,
        page: 0, page_size: 50, max_depth: 1,
      }).catch(() => null)
      if (r && r.file_count > 0) {
        foundSources.push({
          path: root,
          file_count: r.file_count,
          files: r.files.slice(0, 10).map(f => ({ name: f.name, size: f.size })),
        })
      }
    }
    setSources(foundSources)
    if (foundSources.length === 0) {
      setError(t("No readable DCIM folders found on the usual removable drive letters.", "Keine lesbaren DCIM-Ordner auf den üblichen Wechsellaufwerken gefunden."))
    }
    setScanning(false)
  }

  const handleImport = async () => {
    const normalizedTarget = targetDir.trim()
    if (!normalizedTarget) {
      setError(t("Choose a target directory before importing.", "Wähle vor dem Import ein Zielverzeichnis."))
      return
    }
    if (sources.length === 0) {
      setError(t("Scan for camera sources before importing.", "Suche zuerst nach Kameraquellen, bevor du importierst."))
      return
    }
    setImporting(true)
    setImportProgress(0)
    setImportLog([])
    setError(null)

    const allFiles: Array<{ sourcePath: string; name: string }> = []
    for (const src of sources) {
      try {
        let currentPage = 0
        let totalPages = 1
        while (currentPage < totalPages) {
          const r = await libraryBrowsePaginated({
            root_dir: src.path,
            page: currentPage, page_size: COPY_BATCH_SIZE, max_depth: 3,
          }).catch(() => null)
          if (!r) break
          totalPages = Math.max(r.total_pages || 1, 1)
          for (const f of r.files) {
            allFiles.push({ sourcePath: f.path, name: f.name })
          }
          currentPage++
        }
      } catch { /* skip */ }
    }

    const total = allFiles.length
    let done = 0
    let copied = 0
    let skipped = 0
    let errors = 0

    setImportLog(prev => [...prev, t(`Found ${total} files to import`, `${total} Dateien zum Import gefunden`)])
    if (total === 0) {
      setImportProgress(100)
      setImportLog(prev => [...prev, t("No files found to import", "Keine Dateien zum Import gefunden")])
      setImporting(false)
      return
    }

    for (let offset = 0; offset < allFiles.length; offset += COPY_BATCH_SIZE) {
      const batch = allFiles.slice(offset, offset + COPY_BATCH_SIZE)
      try {
        const result = await fileBatchCopy(batch.map(file => file.sourcePath), normalizedTarget)
        copied += result.copied
        skipped += result.skipped
        errors += result.errors
        done += batch.length
        setImportLog(prev => [
          ...prev,
          t(
            `Copied ${result.copied}/${result.total} files (${result.skipped} skipped, ${result.errors} failed)`,
            `${result.copied}/${result.total} Dateien kopiert (${result.skipped} übersprungen, ${result.errors} fehlgeschlagen)`,
          ),
        ])
      } catch {
        done += batch.length
        errors += batch.length
        setImportLog(prev => [...prev, t(`Failed batch at file ${offset + 1}`, `Batch ab Datei ${offset + 1} fehlgeschlagen`)])
      }
      setImportProgress(Math.round((done / total) * 100))
    }

    setImportLog(prev => [...prev, t(
      `Import complete: ${copied} copied, ${skipped} skipped, ${errors} failed`,
      `Import abgeschlossen: ${copied} kopiert, ${skipped} übersprungen, ${errors} fehlgeschlagen`,
    )])

    if (autoOrganize && normalizedTarget && copied > 0) {
      setImportLog(prev => [...prev, t("Starting auto-organize...", "Starte Auto-Organisation...")])
      try {
        await organizeApply({
          source_dirs: [normalizedTarget],
          target_root: normalizedTarget,
          pattern: "{year}/{year_month_day}",
          recursive: true,
          include_hidden: false,
          follow_symlinks: false,
          operation_mode: "move",
          exiftool_path: null,
          include_associated_files: false,
          conflict_policy: "conflict",
          include_patterns: [],
          exclude_patterns: [],
          batch_size: 0,
          date_source: "auto",
          cleanup_empty_dirs: true,
        })
        setImportLog(prev => [...prev, t("Auto-organize complete", "Auto-Organisation abgeschlossen")])
      } catch (e) {
        const message = String(e).split("\n")[0].slice(0, 200)
        setError(message)
        setImportLog(prev => [...prev, t("Auto-organize failed", "Auto-Organisation fehlgeschlagen")])
      }
    }

    setImporting(false)
  }

  const updateTargetDir = (dir: string) => {
    setTargetDir(dir)
    localStorage.setItem("default_source_dir", dir)
    setError(null)
  }

  const handleBrowseTarget = async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-dialog")
      const selected = await open({ directory: true, multiple: false })
      if (selected) {
        const dir = Array.isArray(selected) ? selected[0] : selected
        updateTargetDir(dir)
      }
    } catch {
      setError(t("Folder picker is not available in this runtime.", "Die Ordnerauswahl ist in dieser Laufzeit nicht verfügbar."))
    }
  }

  const toggleAutoOrganize = (checked: boolean) => {
    setAutoOrganize(checked)
    localStorage.setItem("auto_organize_after_import", String(checked))
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Camera className="h-4 w-4" />
          {t("Camera Import", "Kamera-Import")}
        </CardTitle>
        <CardDescription>
          {t("Scan for connected cameras and SD cards.", "Suche nach verbundenen Kameras und SD-Karten.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button variant="outline" size="sm" onClick={scanDrives} disabled={scanning}>
          {scanning ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <HardDrive className="h-3 w-3 mr-1" />}
          {scanning ? t("Scanning...", "Suche...") : t("Scan for DCIM folders", "Nach DCIM-Ordnern suchen")}
        </Button>

        {error && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {sources.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-green-600">{t("Found sources:", "Gefundene Quellen:")}</p>
            {sources.map(s => (
              <details key={s.path} className="text-xs">
                <summary className="flex items-center gap-2 cursor-pointer">
                  <Camera className="h-3 w-3 text-green-500" />
                  <code className="bg-muted px-1 rounded">{s.path}</code>
                  <span className="text-muted-foreground">({s.file_count} {t("files", "Dateien")})</span>
                </summary>
                <div className="ml-5 mt-1 space-y-0.5 max-h-32 overflow-y-auto">
                  {s.files.map((f, i) => (
                    <div key={i} className="text-muted-foreground flex justify-between">
                      <span className="truncate mr-2">{f.name}</span>
                      <span className="shrink-0">{formatSize(f.size)}</span>
                    </div>
                  ))}
                  {s.file_count > 10 && (
                    <p className="text-muted-foreground italic">
                      {t(`...and ${s.file_count - 10} more`, `...und ${s.file_count - 10} weitere`)}
                    </p>
                  )}
                </div>
              </details>
            ))}
            <div className="flex gap-2 mt-2">
              <div className="flex-1 flex gap-1">
                <Input value={targetDir} onChange={e => updateTargetDir(e.target.value)}
                  placeholder={t("Target directory", "Zielverzeichnis")} className="text-xs h-7" />
                <Button variant="outline" size="icon" className="h-7 w-7 shrink-0" onClick={handleBrowseTarget}>
                  <FolderOpen className="h-3 w-3" />
                </Button>
              </div>
              <Button size="sm" disabled={!targetDir || importing} onClick={handleImport}>
                {importing ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                {importing ? t("Importing...", "Importiere...") : t("Import", "Importieren")}
              </Button>
            </div>

            {(importing || importLog.length > 0) && (
              <div className="space-y-2">
                {importing && (
                  <>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-blue-500 dark:bg-blue-400 rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(importProgress, 1)}%` }} />
                    </div>
                    <p className="text-xs text-muted-foreground text-center">{importProgress}%</p>
                  </>
                )}
                <div className="max-h-24 overflow-y-auto bg-muted/20 rounded p-2 space-y-0.5">
                  {importLog.map((msg, i) => (
                    <p key={i} className="text-xs text-muted-foreground font-mono">{msg}</p>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <Switch id="auto-organize" checked={autoOrganize} onCheckedChange={toggleAutoOrganize} />
          <label htmlFor="auto-organize" className="text-xs text-muted-foreground cursor-pointer">
            {t("Auto-organize after import", "Nach Import automatisch organisieren")}
          </label>
        </div>
      </CardContent>
    </Card>
  )
}
