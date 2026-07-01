// desktop/src/pages/SettingsPage.tsx
// Visual refresh — vertical category sidebar, backend cards, range slider for tolerance

import { useCallback, useEffect, useState } from "react"
import { useT } from "@/lib/i18n"
import { userFriendlyError } from "@/lib/error-utils"
import { trackError } from "@/lib/error-tracker"
import { toast } from "@/lib/toast"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import { Switch } from "@/components/ui/switch"
import { useSettingsStore, defaultSettings } from "@/stores/settings-store"
import {
  runtimeDiagnostics, type RuntimeDiagnostics, type DiagnosticCheck,
  clearCache, getAutostartStatus, getHomeDir, pathExists, setAutostart,
} from "@/lib/tauri-bridge"
import type { Language, Theme, Density } from "@/types"
import { FolderSearch, X, Check, RotateCcw, Settings, FolderOpen, ScanFace, Cpu, Download, Upload } from "lucide-react"

const CATEGORIES = [
  { id: "general",  label: ["General",          "Allgemein"],         icon: Settings  },
  { id: "library",  label: ["Library",           "Bibliothek"],        icon: FolderOpen },
  { id: "faces",    label: ["Face Recognition",  "Gesichtserkennung"], icon: ScanFace  },
  { id: "system",   label: ["System",            "System"],            icon: Cpu       },
] as const
type CategoryId = (typeof CATEGORIES)[number]["id"]

export default function SettingsPage() {
  const t = useT()
  const { settings, loading, error, dirty, saved, updateSettings, load, save, reset, setSettings } = useSettingsStore()

  const [diag, setDiag] = useState<RuntimeDiagnostics | null>(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagError, setDiagError] = useState<string | null>(null)
  const [diagOpen, setDiagOpen] = useState(false)
  const [discoveredFolders, setDiscoveredFolders] = useState<string[]>([])
  const [scanningFolders, setScanningFolders] = useState(false)
  const [defaultSourceDir, setDefaultSourceDir] = useState(() => localStorage.getItem("default_source_dir") || "")
  const [showQuickSetup, setShowQuickSetup] = useState(() => !localStorage.getItem("quick_setup_done"))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [justSaved, setJustSaved] = useState(false)
  const [autoStart, setAutoStart] = useState(false)
  const [activeCategory, setActiveCategory] = useState<CategoryId>("general")
  const [lastModified, setLastModified] = useState<Date | null>(null)
  const [resetDialogOpen, setResetDialogOpen] = useState(false)

  useEffect(() => { load() }, [load])
  useEffect(() => { getAutostartStatus().then(setAutoStart).catch(() => setAutoStart(false)) }, [])
  useEffect(() => { if (saved && !lastModified) setLastModified(new Date()) }, [saved, lastModified])

  const validateField = (key: string, value: any) => {
    const newErrors = { ...errors }
    delete newErrors[key]
    if (key === "face_recognition_tolerance") {
      const num = Number(value)
      if (isNaN(num) || num < 0.1 || num > 1.0) newErrors[key] = t("Must be between 0.1 and 1.0", "Muss zwischen 0.1 und 1.0 liegen")
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSave = useCallback(async () => {
    try {
      await save()
      setLastModified(new Date())
      setJustSaved(true)
      toast("success", t("Settings saved", "Einstellungen gespeichert"))
      setTimeout(() => setJustSaved(false), 2000)
    } catch (err) { toast("error", userFriendlyError(err).message) }
  }, [save, t])

  const handleReset = useCallback(async () => {
    try { await reset(); setResetDialogOpen(false); toast("info", t("Settings reset", "Einstellungen zurückgesetzt")) }
    catch (err) { toast("error", userFriendlyError(err).message) }
  }, [reset, t])

  const runDiag = useCallback(async () => {
    setDiagLoading(true); setDiagError(null)
    try { const result = await runtimeDiagnostics(); setDiag(result) }
    catch (err) { trackError("settings.diagnostics", err); setDiagError(userFriendlyError(err).message) }
    finally { setDiagLoading(false) }
  }, [])

  const handleScanMediaFolders = useCallback(async () => {
    setScanningFolders(true); setDiscoveredFolders([])
    try {
      const home = await getHomeDir()
      const isWin = home.includes("\\")
      const candidates: string[] = isWin
        ? [home, `${home}\\Pictures`, `${home}\\Desktop`, `${home}\\Downloads`, `${home}\\Documents`, `${home}\\Videos`]
        : [`${home}/Pictures`, `${home}/Desktop`, `${home}/Downloads`, `${home}/Documents`, `${home}/Videos`]
      const existing: string[] = []
      for (const c of [...new Set(candidates)]) {
        try { const exists = await pathExists(c); if (exists) existing.push(c) } catch {}
      }
      setDiscoveredFolders(existing)
      if (existing.length === 0) toast("info", t("No common media folders found", "Keine üblichen Medienordner gefunden"))
    } catch (err) { trackError("settings.scanMediaFolders", err); toast("error", userFriendlyError(err).message) }
    finally { setScanningFolders(false) }
  }, [t])

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a"); a.href = url; a.download = "media-manager-settings.json"; a.click()
    URL.revokeObjectURL(url)
  }

  const importSettings = () => {
    const input = document.createElement("input"); input.type = "file"; input.accept = ".json"
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]; if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result as string)
          if (!imported || typeof imported !== "object" || Array.isArray(imported)) throw new Error(t("Settings file must contain a JSON object.", "Die Einstellungsdatei muss ein JSON-Objekt enthalten."))
          setSettings({ ...defaultSettings, ...settings, ...imported }); setLastModified(new Date())
          toast("success", t("Settings imported", "Einstellungen importiert"))
        } catch (err) { toast("error", userFriendlyError(err).message || t("Invalid settings file", "Ungültige Einstellungsdatei")) }
      }
      reader.onerror = () => toast("error", t("Could not read settings file", "Einstellungsdatei konnte nicht gelesen werden"))
      reader.readAsText(file)
    }
    input.click()
  }

  const hasErrors = Object.keys(errors).length > 0
  const pythonOk = diag?.python_reachable === true

  return (
    <>
      <PageHeader title={t("Settings", "Einstellungen")} subtitle={t("Application preferences and backend configuration", "Anwendungseinstellungen und Backend-Konfiguration")}>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={exportSettings}>
          <Download className="h-3 w-3" />{t("Export", "Exportieren")}
        </Button>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={importSettings}>
          <Upload className="h-3 w-3" />{t("Import", "Importieren")}
        </Button>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => setResetDialogOpen(true)} disabled={loading}>
          <RotateCcw className="h-3 w-3" />{t("Reset", "Zurücksetzen")}
        </Button>
        <Button size="sm" className="h-8 text-xs gap-1.5" onClick={handleSave} disabled={loading || hasErrors}>
          {justSaved ? <Check className="h-3 w-3" /> : null}
          {justSaved ? t("Saved!", "Gespeichert!") : loading ? t("Saving...", "Speichere...") : t("Save Settings", "Einstellungen speichern")}
        </Button>
      </PageHeader>

      <main className="flex flex-1 overflow-hidden">

        {/* Category sidebar */}
        <nav className="w-44 shrink-0 border-r border-border overflow-y-auto py-2 px-1.5 flex flex-col">
          <div className="flex flex-col gap-px">
            {CATEGORIES.map(cat => {
              const Icon = cat.icon
              const isActive = activeCategory === cat.id
              return (
                <button
                  key={cat.id}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`flex items-center gap-2.5 w-full px-3 py-1.5 rounded-lg text-sm text-left transition-colors ${
                    isActive ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {t(cat.label[0], cat.label[1])}
                </button>
              )
            })}
          </div>

          {dirty && (
            <div className="mt-auto px-2 py-2">
              <p className="text-[10px] text-status-warning">{t("Unsaved changes", "Ungespeicherte Änderungen")}</p>
            </div>
          )}
        </nav>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">

          {error && <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}
          {saved && <div className="rounded-lg border border-status-success/50 bg-status-success/10 px-4 py-3 text-sm text-status-success">{t("Settings saved successfully.", "Einstellungen erfolgreich gespeichert.")}</div>}

          {/* ── GENERAL ── */}
          {activeCategory === "general" && (
            <div className="space-y-4">
              <SectionCard title={t("General", "Allgemein")} subtitle={t("Language, theme, density, and startup preferences.", "Sprache, Design, Dichte und Starteinstellungen.")}>
                <FieldRow label={t("Language", "Sprache")}>
                  <Select value={settings.language} onChange={v => updateSettings({ language: v as Language })}>
                    <option value="en">English</option>
                    <option value="de">Deutsch</option>
                  </Select>
                </FieldRow>
                <FieldRow label={t("Theme", "Design")}>
                  <Select value={settings.theme} onChange={v => updateSettings({ theme: v as Theme })}>
                    <option value="modern-dark">{t("Dark", "Dunkel")}</option>
                    <option value="modern-light">{t("Light", "Hell")}</option>
                    <option value="system">{t("System", "System")}</option>
                  </Select>
                </FieldRow>
                <FieldRow label={t("Density", "Dichte")}>
                  <Select value={settings.density} onChange={v => updateSettings({ density: v as Density })}>
                    <option value="comfortable">{t("Comfortable", "Komfortabel")}</option>
                    <option value="compact">{t("Compact", "Kompakt")}</option>
                  </Select>
                </FieldRow>
                <FieldRow label={t("Start page", "Startseite")}>
                  <Select value={settings.start_page_id} onChange={v => updateSettings({ start_page_id: v })}>
                    <option value="dashboard">Dashboard</option>
                    <option value="library">{t("Library", "Bibliothek")}</option>
                    <option value="organize">{t("Organize", "Organisieren")}</option>
                    <option value="duplicates">{t("Duplicates", "Duplikate")}</option>
                    <option value="people">{t("People", "Personen")}</option>
                    <option value="history">{t("History", "Verlauf")}</option>
                  </Select>
                </FieldRow>
                <Separator />
                <ToggleRow label={t("Confirm before applying changes", "Vor dem Anwenden bestätigen")} description={t("Prompt before move, copy or delete operations", "Eingabeaufforderung vor Verschieben/Kopieren/Löschen")} checked={settings.confirm_before_apply} onCheckedChange={v => updateSettings({ confirm_before_apply: v })} />
                <ToggleRow label={t("Enable command palette (Ctrl+K)", "Befehlspalette aktivieren (Strg+K)")} checked={settings.enable_command_palette} onCheckedChange={v => updateSettings({ enable_command_palette: v })} />
                <ToggleRow label={t("Show onboarding for new users", "Onboarding anzeigen")} checked={settings.show_onboarding} onCheckedChange={v => updateSettings({ show_onboarding: v })} />
                <ToggleRow label={t("Start with Windows", "Mit Windows starten")} description={t("Auto-scan for new images on startup", "Beim Start automatisch nach neuen Bildern scannen")} checked={autoStart} onCheckedChange={async v => {
                  const prev = autoStart; setAutoStart(v)
                  try { await setAutostart({ enable: v }) }
                  catch (err) { setAutoStart(prev); trackError("settings.autostart", err); toast("error", userFriendlyError(err).message) }
                }} />
                <div className="pt-1">
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => { localStorage.removeItem("onboarding_complete"); window.location.reload() }}>
                    {t("Restart onboarding tour", "Onboarding-Tour neu starten")}
                  </Button>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ── LIBRARY ── */}
          {activeCategory === "library" && (
            <div className="space-y-4">
              <SectionCard title={t("Library", "Bibliothek")} subtitle={t("Default source directory, media folder discovery, and cache.", "Standard-Quellverzeichnis, Medienerkennung und Cache.")}>
                {showQuickSetup && (
                  <div className="rounded-lg border border-status-info/20 bg-status-info/8 p-3 mb-2 flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{t("Quick Setup", "Schnell einrichten")}</p>
                      <p className="text-xs text-muted-foreground mt-1">{t("Set your default source directory to get started.", "Standard-Quellverzeichnis festlegen für den schnellen Start.")}</p>
                    </div>
                    <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => { setShowQuickSetup(false); localStorage.setItem("quick_setup_done", "true") }}>
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                )}
                <div>
                  <label className="text-sm font-medium block mb-2">{t("Default source directory", "Standard-Quellverzeichnis")}</label>
                  <div className="flex gap-2">
                    <Input value={defaultSourceDir} placeholder={t("e.g. C:\\Photos", "z.B. C:\\Fotos")} className="text-xs font-mono"
                      onChange={e => { setDefaultSourceDir(e.target.value); validateField("default_source_dir", e.target.value); localStorage.setItem("default_source_dir", e.target.value) }} />
                  </div>
                </div>
                <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 self-start" onClick={handleScanMediaFolders} disabled={scanningFolders}>
                  <FolderSearch className="h-3.5 w-3.5" />
                  {scanningFolders ? t("Scanning...", "Suche...") : t("Scan for media folders", "Nach Medienordnern suchen")}
                </Button>
                {discoveredFolders.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">{t("Discovered:", "Gefunden:")}</p>
                    <div className="flex flex-wrap gap-2">
                      {discoveredFolders.map(folder => (
                        <Badge key={folder} variant={folder === defaultSourceDir ? "default" : "secondary"} className="cursor-pointer hover:opacity-80 text-xs"
                          role="button" tabIndex={0} onClick={() => { setDefaultSourceDir(folder); localStorage.setItem("default_source_dir", folder) }}>
                          {folder}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                <Separator />
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t("Cache", "Cache")}</p>
                  <p className="text-xs text-muted-foreground">{t("Clear cached thumbnails to free up disk space.", "Zwischengespeicherte Miniaturansichten löschen.")}</p>
                  <Button variant="outline" size="sm" className="h-8 text-xs" onClick={async () => {
                    try { await clearCache(); toast("success", t("Cache cleared", "Cache geleert")) }
                    catch (err) { trackError("settings.clearCache", err); toast("error", userFriendlyError(err).message) }
                  }}>{t("Clear cache", "Cache leeren")}</Button>
                </div>
              </SectionCard>
            </div>
          )}

          {/* ── FACE RECOGNITION ── */}
          {activeCategory === "faces" && (
            <div className="space-y-4">
              <SectionCard title={t("Face Recognition", "Gesichtserkennung")} subtitle={t("Backend, tolerance, Python path and GPU acceleration.", "Backend, Toleranz, Python-Pfad und GPU-Beschleunigung.")}>

                {/* Backend selector — 3 horizontal cards */}
                <div>
                  <label className="text-sm font-medium block mb-2">{t("Backend", "Backend")}</label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { value: "insightface", label: "InsightFace", desc: t("Best accuracy, GPU recommended", "Beste Genauigkeit, GPU empfohlen") },
                      { value: "dlib",        label: "dlib",         desc: t("Balanced speed / accuracy", "Ausgewogene Geschwindigkeit") },
                      { value: "opencv",      label: "OpenCV",       desc: t("Fastest, basic accuracy", "Am schnellsten, Basisgenauigkeit") },
                    ].map(backend => (
                      <button
                        key={backend.value}
                        onClick={() => updateSettings({ face_recognition_backend: backend.value })}
                        className={`text-left p-3 rounded-lg border-2 transition-all flex flex-col gap-1 ${
                          settings.face_recognition_backend === backend.value
                            ? "border-primary bg-primary/8"
                            : "border-border hover:border-primary/40"
                        }`}
                      >
                        <span className={`text-sm font-medium ${settings.face_recognition_backend === backend.value ? "text-primary" : "text-foreground"}`}>{backend.label}</span>
                        <span className="text-[10px] text-muted-foreground leading-tight">{backend.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tolerance slider */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-medium">{t("Tolerance", "Toleranz")}</label>
                    <span className="text-sm font-semibold text-primary font-mono">{settings.face_recognition_tolerance.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0.1" max="1.0" step="0.05"
                    value={settings.face_recognition_tolerance}
                    onChange={e => { validateField("face_recognition_tolerance", e.target.value); updateSettings({ face_recognition_tolerance: Number(e.target.value) }) }}
                    className="w-full h-1.5 rounded-full appearance-none bg-muted accent-primary cursor-pointer"
                  />
                  <div className="flex justify-between mt-1.5">
                    <span className="text-[10px] text-muted-foreground">0.1 — {t("Strict", "Streng")}</span>
                    <span className="text-[10px] text-muted-foreground">1.0 — {t("Permissive", "Permissiv")}</span>
                  </div>
                  {errors.face_recognition_tolerance && <p className="text-xs text-destructive mt-1">{errors.face_recognition_tolerance}</p>}
                  <p className="text-xs text-muted-foreground mt-1">{t("Lower = stricter matching · Higher = more matches (more false positives)", "Niedriger = strengerer Abgleich · Höher = mehr Treffer (mehr Falschpositive)")}</p>
                </div>

                <div className="rounded-md border border-border bg-background p-3">
                  <ToggleRow label={t("GPU Acceleration (CUDA)", "GPU-Beschleunigung (CUDA)")} description={t("Requires CUDA-compatible NVIDIA GPU", "Benötigt CUDA-kompatible NVIDIA-GPU")} checked={settings.face_recognition_gpu} onCheckedChange={v => updateSettings({ face_recognition_gpu: v })} />
                </div>
              </SectionCard>
            </div>
          )}

          {/* ── SYSTEM / DIAGNOSTICS ── */}
          {activeCategory === "system" && (
            <div className="space-y-4">
              <SectionCard title={t("Diagnostics", "Diagnose")} subtitle={t("Python bridge health and environment information.", "Python-Bridge-Status und Umgebungsinformationen.")}>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => { setDiagOpen(true); runDiag() }} disabled={diagLoading}>
                    {diagLoading ? <>{t("Checking...", "Prüfe...")}</> : t("Refresh diagnostics", "Diagnose aktualisieren")}
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setDiagOpen(v => !v)}>
                    {diagOpen ? t("Hide", "Verbergen") : t("Show", "Anzeigen")}
                  </Button>
                </div>

                {diagError && <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">{diagError}</div>}

                {diagOpen && diag && (
                  <div className="space-y-2 text-sm mt-1">
                    <StatusRow label={t("Python Reachable", "Python erreichbar")} ok={pythonOk} detail={diag.python_error} />
                    <StatusRow label={t("media_manager import", "media_manager Import")} ok={diag.media_manager_import?.ok} detail={diag.media_manager_import?.error} />
                    <StatusRow label={t("bridge_settings import", "bridge_settings Import")} ok={diag.bridge_settings_import?.ok} detail={diag.bridge_settings_import?.error} />
                    <StatusRow label={t("Settings file", "Einstellungsdatei")} ok={diag.settings_file_exists} detail={diag.settings_file_exists ? diag.settings_path : `${t("Not found:", "Nicht gefunden:")} ${diag.settings_path}`} />
                    <Separator />
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Required Dependencies", "Erforderliche Abhängigkeiten")}</p>
                    {diag.dependencies?.required.map(item => <DependencyRow key={item.module} item={item} required />)}
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Feature Dependencies", "Feature-Abhängigkeiten")}</p>
                    {diag.dependencies?.features.map(item => <DependencyRow key={item.module} item={item} />)}
                    <StatusRow label="ExifTool" ok={diag.exiftool?.ok ?? Boolean(diag.exiftool_version)} detail={diag.exiftool?.version ?? diag.exiftool?.error ?? undefined} warning />
                    <Separator />
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                      <InfoRow label={t("Python executable", "Python-Programm")} value={diag.python_exe} />
                      <InfoRow label={t("Python version", "Python-Version")} value={diag.python_version ?? "—"} />
                      <InfoRow label={t("Project root", "Projektstamm")} value={diag.project_root} />
                      <InfoRow label="PYTHONPATH" value={diag.pythonpath_prepended || "—"} />
                      {diag.system?.cpu_count != null && <InfoRow label={t("CPU cores", "CPU-Kerne")} value={String(diag.system.cpu_count)} />}
                      {diag.system?.disk_free_gb != null && <InfoRow label={t("Disk free", "Speicher frei")} value={`${diag.system.disk_free_gb} GB / ${diag.system.disk_total_gb} GB`} />}
                      <StatusRow label="OpenCV" ok={diag.gpu?.opencv_dnn} detail={diag.gpu?.opencv_version ?? undefined} />
                      <StatusRow label="CUDA" ok={diag.gpu?.cuda} detail={diag.gpu?.recommendation ?? undefined} />
                    </div>
                  </div>
                )}

                {diagOpen && !diag && !diagError && !diagLoading && (
                  <p className="text-sm text-muted-foreground">{t("Click Refresh to check Python bridge health.", "Aktualisieren klicken, um die Python-Bridge zu prüfen.")}</p>
                )}
              </SectionCard>
            </div>
          )}

          {lastModified && (
            <p className="text-[10px] text-muted-foreground">{t("Last saved", "Zuletzt gespeichert")}: {lastModified.toLocaleString()}</p>
          )}
        </div>
      </main>

      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Reset settings?", "Einstellungen zurücksetzen?")}</DialogTitle>
            <DialogDescription>{t("Reset all settings to their default values. This cannot be undone.", "Alle Einstellungen auf die Standardwerte zurücksetzen. Das kann nicht rückgängig gemacht werden.")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setResetDialogOpen(false)}>{t("Cancel", "Abbrechen")}</Button>
            <Button variant="destructive" size="sm" onClick={handleReset}>{t("Reset", "Zurücksetzen")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function SectionCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-border bg-card overflow-hidden">
      <div className="px-[17px] py-3.5 border-b border-border">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      <div className="px-[17px] py-4 flex flex-col gap-4">{children}</div>
    </div>
  )
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[180px_1fr] items-center gap-3">
      <label className="text-sm text-muted-foreground">{label}</label>
      {children}
    </div>
  )
}

function ToggleRow({ label, description, checked, onCheckedChange }: { label: string; description?: string; checked: boolean; onCheckedChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm text-foreground">{label}</p>
        {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} className="shrink-0" />
    </div>
  )
}

function Select({ value, onChange, children }: { value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <select
      value={value}
      onChange={e => onChange(e.target.value)}
      className="flex h-8 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-sm"
    >
      {children}
    </select>
  )
}

function StatusRow({ label, ok, detail, warning = false }: { label: string; ok?: boolean; detail?: string; warning?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={`inline-flex h-2 w-2 shrink-0 rounded-full ${ok ? "bg-status-success" : warning ? "bg-status-warning" : "bg-destructive"}`} />
      <span className="text-sm font-medium">{label}</span>
      {detail && <span className="truncate text-xs text-muted-foreground">{detail}</span>}
    </div>
  )
}

function DependencyRow({ item, required = false }: { item: DiagnosticCheck; required?: boolean }) {
  return <StatusRow label={`${item.name} (${item.module})`} ok={item.ok} warning={!required} detail={item.ok ? item.version ?? undefined : item.error} />
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</span>
      <span className="truncate font-mono text-xs text-foreground/80">{value}</span>
    </div>
  )
}
