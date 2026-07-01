// desktop/src/pages/DashboardPage.tsx
// Visual refresh — all business logic preserved, layout matches mockup design system

import { useState, useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/layout/PageHeader"
import { CameraImport } from "@/components/shared/CameraImport"
import { OnboardingTour } from "@/components/shared/OnboardingTour"
import { backgroundScan, healthScanDirectory, smartAlbumsSuggest, libraryStats, sizeReport, peopleCatalogList, historyList, type HistoryRunEntry } from "@/lib/tauri-bridge"
import { sendNotification, isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification"
import {
  FolderOpen, FolderSync, Scan, Users, X, Clock, Plus, Trash2,
  Zap, Activity, ChevronRight,
} from "lucide-react"

export default function DashboardPage() {
  const t = useT()
  const navigate = useNavigate()

  const greeting =
    new Date().getHours() < 12 ? t("Good morning!", "Guten Morgen!")
    : new Date().getHours() < 18 ? t("Good afternoon!", "Guten Tag!")
    : t("Good evening!", "Guten Abend!")

  const [lastBackup, setLastBackup] = useState<string | null>(() => localStorage.getItem("last_backup_date"))
  const needsBackup = !lastBackup || (Date.now() - new Date(lastBackup).getTime()) > 7 * 24 * 60 * 60 * 1000

  const [showTour, setShowTour] = useState(() => localStorage.getItem("onboarding_complete") !== "true")
  const [healthResult, setHealthResult] = useState<any>(null)
  const [smartAlbums, setSmartAlbums] = useState<any[]>([])

  useEffect(() => {
    const src = localStorage.getItem("default_source_dir")
    if (!src) return
    smartAlbumsSuggest({ source_dir: src, max_files: 500 })
      .then(r => setSmartAlbums(r.suggestions?.slice(0, 4) || []))
      .catch(() => {})
  }, [])

  const [stats, setStats] = useState<{ totalFiles: number; recoverableBytes: number; facesDetected: number } | null>(null)
  const [statsLoading, setStatsLoading] = useState(false)
  const [recentRuns, setRecentRuns] = useState<HistoryRunEntry[]>([])

  // ponytail: duplicates-found stat skipped — no cheap count available without running a full duplicate scan; add if/when a cached scan result becomes available
  useEffect(() => {
    const src = localStorage.getItem("default_source_dir")
    if (!src) return
    setStatsLoading(true)
    Promise.all([
      libraryStats({ source_dir: src, sample_limit: 1 }),
      sizeReport({ source_dir: src, top_n: 1 }),
    ]).then(([lib, size]) => {
      setStats(prev => ({ totalFiles: lib.total_files, recoverableBytes: size.duplicate_space_wasted_bytes, facesDetected: prev?.facesDetected ?? 0 }))
      setStatsLoading(false)
    }).catch(() => { setStatsLoading(false) })

    const catalogPath = localStorage.getItem("people_catalog_path")
    if (catalogPath) {
      peopleCatalogList({ catalog_path: catalogPath })
        .then(r => setStats(prev => prev ? { ...prev, facesDetected: r.people.reduce((s, p) => s + p.face_count, 0) } : prev))
        .catch(() => {})
    }

    historyList().then(r => setRecentRuns(r.runs.slice(0, 5))).catch(() => {})
  }, [])

  const [bgMode, setBgMode] = useState(() => {
    if (localStorage.getItem("background_launched") === "true") return true
    const params = new URLSearchParams(window.location.search)
    return params.get("background") === "true"
  })
  const [startupReport, setStartupReport] = useState<any>(null)

  useEffect(() => {
    if (bgMode) {
      localStorage.removeItem("background_launched")
      runBackgroundCheck()
    }
  }, [])

  const runBackgroundCheck = async () => {
    try {
      const sources = JSON.parse(localStorage.getItem("watch_folders") || "[]")
      if (sources.length === 0) {
        const defSource = localStorage.getItem("default_source_dir")
        if (defSource) sources.push(defSource)
      }
      if (sources.length === 0) return
      const scanResult = await backgroundScan({ source_dirs: sources })
      if (scanResult.total_new > 0) {
        try {
          const permitted = await isPermissionGranted()
          if (permitted) {
            await sendNotification({ title: "Media Manager", body: t(`${scanResult.total_new} new files found`, `${scanResult.total_new} neue Dateien gefunden`) })
          } else {
            const result = await requestPermission()
            if (result === "granted") await sendNotification({ title: "Media Manager", body: t(`${scanResult.total_new} new files found`, `${scanResult.total_new} neue Dateien gefunden`) })
          }
        } catch {}
      }
      setStartupReport({ time: new Date().toISOString(), new_files: scanResult.total_new, modified: scanResult.total_modified, total: scanResult.total_scanned, scan_duration: scanResult.scan_duration_seconds })
    } catch (e) { console.error("Background check failed:", e) }
  }

  const [watchFolders, setWatchFolders] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("watch_folders") || "[]") } catch { return [] }
  })
  const [newFolderInput, setNewFolderInput] = useState("")

  const [scheduledTasks, setScheduledTasks] = useState<Array<{ id: string; action: string; schedule: string }>>(() => {
    try { return JSON.parse(localStorage.getItem("scheduled_tasks") || "[]") } catch { return [] }
  })
  const [newTaskAction, setNewTaskAction] = useState("Organize")
  const [newTaskSchedule, setNewTaskSchedule] = useState("On app start")

  useEffect(() => {
    localStorage.setItem("scheduled_tasks", JSON.stringify(scheduledTasks))
  }, [scheduledTasks])

  const addWatchFolder = () => {
    const val = newFolderInput.trim()
    if (!val) return
    const next = [...watchFolders, val]
    setWatchFolders(next)
    localStorage.setItem("watch_folders", JSON.stringify(next))
    setNewFolderInput("")
  }

  return (
    <>
      <PageHeader
        title={greeting}
        subtitle={t("What would you like to do today?", "Was möchtest du heute tun?")}
      >
        <Button size="sm" variant="outline" onClick={() => setShowTour(true)} className="h-8 text-xs gap-1.5">
          {t("Start tour", "Tour starten")}
        </Button>
        <Button size="sm" onClick={() => navigate("/organize")} className="h-8 text-xs gap-1.5">
          <Zap className="h-3.5 w-3.5" />
          {t("New Scan", "Neuer Scan")}
        </Button>
      </PageHeader>

      <main className="flex-1 overflow-y-auto">
        <div className="p-5 space-y-4 max-w-6xl">

          {/* Backup banner */}
          {needsBackup && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-status-warning/30 bg-status-warning/8 px-3.5 py-2.5 text-sm">
              <p className="text-status-warning font-medium text-xs">
                {t("Backup reminder — ", "Backup-Erinnerung — ")}
                <span className="font-normal text-muted-foreground">
                  {lastBackup ? t(`Last: ${new Date(lastBackup).toLocaleDateString()}`, `Letztes: ${new Date(lastBackup).toLocaleDateString()}`) : t("No backup yet", "Noch kein Backup")}
                </span>
              </p>
              <Button size="sm" variant="outline" className="h-7 text-xs shrink-0" onClick={() => { localStorage.setItem("last_backup_date", new Date().toISOString()); setLastBackup(new Date().toISOString()) }}>
                {t("Done", "Erledigt")}
              </Button>
            </div>
          )}

          {/* Startup report banner */}
          {bgMode && startupReport && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-status-success/30 bg-status-success/8 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <div className="h-2 w-2 rounded-full bg-status-success shrink-0" />
                <span className="text-xs font-medium text-status-success">
                  {t("Startup scan complete — ", "Startup-Scan abgeschlossen — ")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t(`${startupReport.new_files} new files in ${startupReport.scan_duration?.toFixed(1)}s`, `${startupReport.new_files} neue Dateien in ${startupReport.scan_duration?.toFixed(1)}s`)}
                </span>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => navigate("/duplicates")}>{t("Check duplicates", "Duplikate prüfen")}</Button>
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setBgMode(false)}><X className="h-3 w-3" /></Button>
              </div>
            </div>
          )}

          {/* Stats row */}
          {statsLoading && (
            <div className="grid grid-cols-3 gap-2.5">
              {[0, 1, 2].map(i => (
                <div key={i} className="rounded-lg border border-border bg-card p-3.5 h-[62px]">
                  <div className="skeleton h-5 w-16 rounded" />
                  <div className="skeleton h-3 w-20 rounded mt-2" />
                </div>
              ))}
            </div>
          )}
          {!statsLoading && stats && (
            <div className="grid grid-cols-3 gap-2.5">
              <StatCard label={t("Total Files", "Dateien gesamt")} value={stats.totalFiles.toLocaleString()} />
              <StatCard label={t("Recoverable Space", "Rückgewinnbarer Speicher")} value={formatBytes(stats.recoverableBytes)} tone="warning" />
              <StatCard label={t("Faces Detected", "Erkannte Gesichter")} value={stats.facesDetected.toLocaleString()} tone="info" />
            </div>
          )}

          {/* Two-column body */}
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4">

            {/* Left: Quick Actions */}
            <div className="space-y-4">

              {/* Quick nav actions */}
              <div className="rounded-lg border border-border bg-card overflow-hidden card-hover">
                <div className="px-3.5 py-2.5 border-b border-border">
                  <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Quick Actions", "Schnellzugriff")}</h2>
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                  {[
                    { to: "/duplicates", icon: Scan, label: t("Scan for duplicates", "Duplikate suchen"), desc: t("Free up space", "Speicher freigeben"), color: "text-status-warning" },
                    { to: "/people", icon: Users, label: t("Face recognition", "Gesichtserkennung"), desc: t("Identify people", "Personen erkennen"), color: "text-status-info" },
                    { to: "/organize", icon: FolderSync, label: t("Organize library", "Bibliothek organisieren"), desc: t("Sort by date", "Nach Datum sortieren"), color: "text-status-success" },
                    { to: "/library", icon: FolderOpen, label: t("Browse library", "Bibliothek durchsuchen"), desc: t("View all media", "Alle Medien ansehen"), color: "text-primary" },
                  ].map(item => (
                    <button
                      key={item.to}
                      onClick={() => navigate(item.to)}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-md hover:bg-muted/60 text-left transition-colors group"
                    >
                      <item.icon className={`h-3.5 w-3.5 shrink-0 ${item.color}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">{item.label}</p>
                        <p className="text-xs text-muted-foreground">{item.desc}</p>
                      </div>
                      <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/30 group-hover:text-muted-foreground transition-colors shrink-0" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Recent Activity */}
              {recentRuns.length > 0 && (
                <div className="rounded-lg border border-border bg-card overflow-hidden card-hover">
                  <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Recent Activity", "Letzte Aktivität")}</h2>
                    <button onClick={() => navigate("/history")} className="text-xs text-primary hover:underline">{t("View all →", "Alle ansehen →")}</button>
                  </div>
                  <div className="p-1.5 flex flex-col gap-0.5">
                    {recentRuns.map(run => (
                      <div key={run.run_id} className="flex items-start gap-2.5 px-2 py-1.5">
                        <div className={`h-1.5 w-1.5 rounded-full shrink-0 mt-1.5 ${run.valid ? run.mode === "apply" ? "bg-status-success" : "bg-status-info" : "bg-destructive"}`} />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs text-foreground truncate">{run.command || t("Unknown", "Unbekannt")}</p>
                          <p className="text-[10px] text-muted-foreground/70">{run.created_at_utc ? new Date(run.created_at_utc).toLocaleString() : "—"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Health scan */}
              <div className="rounded-lg border border-border bg-card overflow-hidden card-hover">
                <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                    <Activity className="h-3 w-3" />
                    {t("File Health", "Datei-Gesundheit")}
                  </h2>
                </div>
                <div className="px-3.5 py-3">
                  {healthResult ? (
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2">
                        <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${healthResult.health_score >= 90 ? "bg-status-success" : healthResult.health_score >= 70 ? "bg-status-warning" : "bg-status-error"}`} />
                        <span className="text-xl font-bold text-foreground">{healthResult.health_score}%</span>
                        <span className="text-xs text-muted-foreground">{t("healthy", "gesund")}</span>
                      </div>
                      {healthResult.unhealthy_count > 0 && (
                        <p className="text-xs text-status-error">{healthResult.unhealthy_count} {t("issues found", "Probleme gefunden")}</p>
                      )}
                    </div>
                  ) : (
                    <Button variant="outline" size="sm" className="h-7 text-xs" onClick={async () => {
                      const src = localStorage.getItem("default_source_dir")
                      if (!src) return
                      const r = await healthScanDirectory({ source_dir: src, max_files: 500 })
                      setHealthResult(r)
                    }}>
                      {t("Scan health", "Gesundheit prüfen")}
                    </Button>
                  )}
                </div>
              </div>

              {/* Smart Albums */}
              {smartAlbums.length > 0 && (
                <div className="rounded-lg border border-border bg-card overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Smart Albums", "Smart-Alben")}</h2>
                    <button onClick={() => navigate("/library")} className="text-xs text-primary hover:underline">{t("View all →", "Alle ansehen →")}</button>
                  </div>
                  <div className="p-2 grid grid-cols-2 gap-2">
                    {smartAlbums.map((album, i) => (
                      <button key={i} onClick={() => navigate("/library")}
                        className="text-left p-2.5 rounded-md border border-border hover:border-primary/40 hover:bg-muted/40 transition-colors">
                        <p className="text-sm font-medium truncate">{album.name}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{album.file_count} {t("photos", "Fotos")}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Watch Folders + Scheduled Tasks */}
            <div className="flex flex-col gap-4">

              {/* Watch Folders */}
              <div className="rounded-lg border border-border bg-card overflow-hidden card-hover">
                <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Watch Folders", "Überwachte Ordner")}</h2>
                </div>
                <div className="px-2.5 py-2 flex flex-col gap-0.5">
                  {watchFolders.length === 0 && (
                    <p className="text-xs text-muted-foreground px-1.5 py-2">{t("No folders watched.", "Keine Ordner überwacht.")}</p>
                  )}
                  {watchFolders.map(f => (
                    <div key={f} className="flex items-center gap-2 px-1.5 py-1.5 rounded-md hover:bg-muted/40 group">
                      <div className="h-1.5 w-1.5 rounded-full bg-status-success shrink-0" />
                      <span className="flex-1 text-xs font-mono text-muted-foreground truncate">{f}</span>
                      <button
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          const next = watchFolders.filter(w => w !== f)
                          setWatchFolders(next)
                          localStorage.setItem("watch_folders", JSON.stringify(next))
                        }}
                        aria-label={t("Remove folder", "Ordner entfernen")}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <div className="flex gap-1.5 mt-1.5 pt-1.5 border-t border-border/50">
                    <Input
                      value={newFolderInput}
                      onChange={e => setNewFolderInput(e.target.value)}
                      placeholder={t("Add folder path...", "Ordnerpfad hinzufügen...")}
                      className="h-7 text-xs font-mono"
                      onKeyDown={e => { if (e.key === "Enter") addWatchFolder() }}
                    />
                    <Button size="icon" variant="outline" className="h-7 w-7 shrink-0" onClick={addWatchFolder}>
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Scheduled Tasks */}
              <div className="rounded-lg border border-border bg-card overflow-hidden card-hover">
                <div className="px-3.5 py-2.5 border-b border-border flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                    <Clock className="h-3 w-3" />
                    {t("Scheduled Tasks", "Geplante Aufgaben")}
                  </h2>
                </div>
                <div className="px-2.5 py-2 flex flex-col gap-0.5">
                  {scheduledTasks.length === 0 && (
                    <p className="text-xs text-muted-foreground px-1.5 py-2">{t("No tasks scheduled.", "Keine Aufgaben geplant.")}</p>
                  )}
                  {scheduledTasks.map(task => (
                    <div key={task.id} className="flex items-center gap-2 px-1.5 py-1.5 rounded-md hover:bg-muted/40 group">
                      <Clock className="h-3 w-3 text-status-info shrink-0" />
                      <span className="flex-1 text-xs text-muted-foreground">{task.action}</span>
                      <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded">{task.schedule}</span>
                      <button
                        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground"
                        onClick={() => { const next = scheduledTasks.filter(t2 => t2.id !== task.id); setScheduledTasks(next) }}
                        aria-label={t("Remove task", "Aufgabe entfernen")}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <div className="flex gap-1.5 mt-1.5 pt-1.5 border-t border-border/50 flex-wrap">
                    <select
                      value={newTaskAction}
                      onChange={e => setNewTaskAction(e.target.value)}
                      className="h-7 text-xs rounded-md border border-border bg-background px-2 py-0.5 flex-1 min-w-0"
                    >
                      <option value="Organize">{t("Organize", "Organisieren")}</option>
                      <option value="Scan Duplicates">{t("Scan Duplicates", "Duplikate scannen")}</option>
                      <option value="Face Scan">{t("Face Scan", "Gesichter scannen")}</option>
                    </select>
                    <select
                      value={newTaskSchedule}
                      onChange={e => setNewTaskSchedule(e.target.value)}
                      className="h-7 text-xs rounded-md border border-border bg-background px-2 py-0.5 flex-1 min-w-0"
                    >
                      <option value="Daily">{t("Daily", "Täglich")}</option>
                      <option value="Weekly">{t("Weekly", "Wöchentlich")}</option>
                      <option value="On app start">{t("On app start", "Bei App-Start")}</option>
                    </select>
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7 shrink-0"
                      onClick={() => {
                        const next = [...scheduledTasks, { id: crypto.randomUUID(), action: newTaskAction, schedule: newTaskSchedule }]
                        setScheduledTasks(next)
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>

            </div>
          </div>

        </div>
      </main>

      <CameraImport />
      {showTour && <OnboardingTour onClose={() => setShowTour(false)} />}
    </>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function StatCard({ label, value, tone }: { label: string; value: string; tone?: "warning" | "info" }) {
  const valueColor = tone === "warning" ? "text-status-warning" : tone === "info" ? "text-status-info" : "text-foreground"
  return (
    <div className="rounded-lg border border-border bg-card p-3.5 card-hover">
      <p className={`text-xl font-bold tracking-tight ${valueColor}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{label}</p>
    </div>
  )
}
