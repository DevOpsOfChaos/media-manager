import { useCallback, useEffect, useState } from "react"
import { useT } from "@/lib/i18n"
import { userFriendlyError } from "@/lib/error-utils"
import { trackError } from "@/lib/error-tracker"
import { toast } from "@/lib/toast"
import { PageHeader } from "@/components/layout/PageHeader"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import { useSettingsStore, defaultSettings } from "@/stores/settings-store"
import {
  runtimeDiagnostics,
  type RuntimeDiagnostics,
  type DiagnosticCheck,
  clearCache,
  getAutostartStatus,
  getHomeDir,
  pathExists,
  setAutostart,
} from "@/lib/tauri-bridge"
import type { Language, Theme, Density } from "@/types"
import {
  FolderSearch, X, Check, RotateCcw,
  Settings, FolderOpen, ScanFace, Cpu, Download, Upload,
} from "lucide-react"
import { Switch } from "@/components/ui/switch"

const CATEGORIES = [
  { id: "general", icon: Settings },
  { id: "library", icon: FolderOpen },
  { id: "faces", icon: ScanFace },
  { id: "system", icon: Cpu },
] as const

type CategoryId = (typeof CATEGORIES)[number]["id"]

const CATEGORY_LABELS: Record<CategoryId, [string, string]> = {
  general: ["General", "Allgemein"],
  library: ["Library", "Bibliothek"],
  faces: ["Face Recognition", "Gesichtserkennung"],
  system: ["System", "System"],
}

export default function SettingsPage() {
  const t = useT()
  const {
    settings,
    loading,
    error,
    dirty,
    saved,
    updateSettings,
    load,
    save,
    reset,
    setSettings,
  } = useSettingsStore()

  const [diag, setDiag] = useState<RuntimeDiagnostics | null>(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagError, setDiagError] = useState<string | null>(null)
  const [diagOpen, setDiagOpen] = useState(false)
  const [discoveredFolders, setDiscoveredFolders] = useState<string[]>([])
  const [scanningFolders, setScanningFolders] = useState(false)
  const [defaultSourceDir, setDefaultSourceDir] = useState(
    () => localStorage.getItem("default_source_dir") || ""
  )
  const [showQuickSetup, setShowQuickSetup] = useState(() => !localStorage.getItem("quick_setup_done"))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [justSaved, setJustSaved] = useState(false)
  const [autoStart, setAutoStart] = useState(false)
  const [activeCategory, setActiveCategory] = useState<CategoryId>("general")
  const [lastModified, setLastModified] = useState<Date | null>(null)
  const [resetDialogOpen, setResetDialogOpen] = useState(false)

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    getAutostartStatus()
      .then(setAutoStart)
      .catch(() => setAutoStart(false))
  }, [])

  useEffect(() => {
    if (saved && !lastModified) {
      setLastModified(new Date())
    }
  }, [saved, lastModified])

  const validateField = (key: string, value: any) => {
    const newErrors = { ...errors }
    delete newErrors[key]

    if (key === "face_recognition_tolerance") {
      const num = Number(value)
      if (isNaN(num) || num < 0.1 || num > 1.0) {
        newErrors[key] = t("Must be between 0.1 and 1.0", "Muss zwischen 0.1 und 1.0 liegen")
      }
    }
    if (key === "default_source_dir" && value && !value.trim()) {
      // Optional field, no error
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
    } catch (err) {
      toast("error", userFriendlyError(err).message)
    }
  }, [save, t])

  const handleReset = useCallback(async () => {
    try {
      await reset()
      setResetDialogOpen(false)
      toast("info", t("Settings reset", "Einstellungen zurückgesetzt"))
    } catch (err) {
      toast("error", userFriendlyError(err).message)
    }
  }, [reset, t])

  const runDiag = useCallback(async () => {
    setDiagLoading(true)
    setDiagError(null)
    try {
      const result = await runtimeDiagnostics()
      setDiag(result)
    } catch (err) {
      trackError("settings.diagnostics", err)
      setDiagError(userFriendlyError(err).message)
    } finally {
      setDiagLoading(false)
    }
  }, [])

  const pythonOk = diag?.python_reachable === true

  const handleScanMediaFolders = useCallback(async () => {
    setScanningFolders(true)
    setDiscoveredFolders([])
    try {
      const home = await getHomeDir()
      const isWin = home.includes("\\")
      const candidates: string[] = isWin
        ? [home, `${home}\\Pictures`, `${home}\\Desktop`, `${home}\\Downloads`, `${home}\\Documents`, `${home}\\Videos`]
        : [`${home}/Pictures`, `${home}/Desktop`, `${home}/Downloads`, `${home}/Documents`, `${home}/Videos`]

      const existing: string[] = []
      for (const c of [...new Set(candidates)]) {
        try {
          const exists = await pathExists(c)
          if (exists) existing.push(c)
        } catch {
          // skip
        }
      }
      setDiscoveredFolders(existing)
      if (existing.length === 0) {
        toast("info", t("No common media folders found", "Keine üblichen Medienordner gefunden"))
      }
    } catch (err) {
      trackError("settings.scanMediaFolders", err)
      toast("error", userFriendlyError(err).message)
    } finally {
      setScanningFolders(false)
    }
  }, [t])

  const handleSetDefaultSource = (folder: string) => {
    setDefaultSourceDir(folder)
    localStorage.setItem("default_source_dir", folder)
  }

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "media-manager-settings.json"
    a.click()
    URL.revokeObjectURL(url)
  }

  const importSettings = () => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = ".json"
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result as string)
          if (!imported || typeof imported !== "object" || Array.isArray(imported)) {
            throw new Error(t("Settings file must contain a JSON object.", "Die Einstellungsdatei muss ein JSON-Objekt enthalten."))
          }
          setSettings({ ...defaultSettings, ...settings, ...imported })
          setLastModified(new Date())
          toast("success", t("Settings imported", "Einstellungen importiert"))
        } catch (err) {
          toast("error", userFriendlyError(err).message || t("Invalid settings file", "Ungültige Einstellungsdatei"))
        }
      }
      reader.onerror = () => {
        toast("error", t("Could not read settings file", "Einstellungsdatei konnte nicht gelesen werden"))
      }
      reader.readAsText(file)
    }
    input.click()
  }

  const hasErrors = Object.keys(errors).length > 0

  return (
    <>
      <PageHeader title={t("Settings", "Einstellungen")} />
      <main className="flex flex-1 gap-4 p-6">
        <div className="flex-1 max-w-5xl space-y-4">

          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {error}
            </div>
          )}
          {saved && (
            <div className="rounded-lg border border-green-500/50 bg-green-500/10 px-4 py-3 text-sm text-green-600 dark:text-green-400">
              {t("Settings saved successfully.", "Einstellungen erfolgreich gespeichert.")}
            </div>
          )}

          <div className="flex items-center gap-3 flex-wrap">
            <Button variant="default" size="sm" onClick={handleSave} disabled={loading || hasErrors}>
              {justSaved ? <Check className="h-4 w-4 mr-1" /> : null}
              {justSaved ? t("Saved!", "Gespeichert!") : loading ? t("Saving...", "Speichere...") : t("Save Settings", "Einstellungen speichern")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setResetDialogOpen(true)} disabled={loading}>
              <RotateCcw className="h-3 w-3 mr-1" /> {t("Reset to defaults", "Auf Standard zurücksetzen")}
            </Button>
            <Button variant="outline" size="sm" onClick={exportSettings}>
              <Download className="h-3 w-3 mr-1" /> {t("Export", "Exportieren")}
            </Button>
            <Button variant="outline" size="sm" onClick={importSettings}>
              <Upload className="h-3 w-3 mr-1" /> {t("Import", "Importieren")}
            </Button>
            {dirty && (
              <span className="text-xs text-muted-foreground">
                {t("Unsaved changes", "Ungespeicherte Änderungen")}
              </span>
            )}
            {lastModified && (
              <div className="text-[10px] text-muted-foreground">
                {t("Last saved", "Zuletzt gespeichert")}: {lastModified.toLocaleString()}
              </div>
            )}
          </div>

          <div className="flex gap-1 border-b pb-2">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon
              const [en, de] = CATEGORY_LABELS[cat.id]
              const isActive = activeCategory === cat.id
              return (
                <Button
                  key={cat.id}
                  variant={isActive ? "default" : "ghost"}
                  size="sm"
                  onClick={() => setActiveCategory(cat.id)}
                  className="gap-1.5"
                >
                  <Icon className="h-4 w-4" />
                  {t(en, de)}
                </Button>
              )
            })}
          </div>

          {activeCategory === "general" && (
            <Card>
              <CardHeader>
                <CardTitle>{t("General", "Allgemein")}</CardTitle>
                <CardDescription>
                  {t("Language, theme, density, and startup preferences.", "Sprache, Design, Dichte und Starteinstellungen.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Language", "Sprache")}</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                    value={settings.language}
                    onChange={(e) =>
                      updateSettings({ language: e.target.value as Language })
                    }
                  >
                    <option value="en">English</option>
                    <option value="de">Deutsch</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Theme", "Design")}</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                    value={settings.theme}
                    onChange={(e) =>
                      updateSettings({ theme: e.target.value as Theme })
                    }
                  >
                    <option value="modern-dark">{t("Dark", "Dunkel")}</option>
                    <option value="modern-light">{t("Light", "Hell")}</option>
                    <option value="system">{t("System", "System")}</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Density", "Dichte")}</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                    value={settings.density}
                    onChange={(e) =>
                      updateSettings({ density: e.target.value as Density })
                    }
                  >
                    <option value="comfortable">{t("Comfortable", "Komfortabel")}</option>
                    <option value="compact">{t("Compact", "Kompakt")}</option>
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Start Page", "Startseite")}</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                    value={settings.start_page_id}
                    onChange={(e) =>
                      updateSettings({ start_page_id: e.target.value })
                    }
                  >
                    <option value="dashboard">{t("Dashboard", "Dashboard")}</option>
                    <option value="library">{t("Library", "Bibliothek")}</option>
                    <option value="organize">{t("Organize", "Organisieren")}</option>
                    <option value="duplicates">{t("Duplicates", "Duplikate")}</option>
                    <option value="people">{t("People", "Personen")}</option>
                    <option value="history">{t("History", "Verlauf")}</option>
                  </select>
                </div>

                <Separator />

                <p className="text-xs font-medium text-muted-foreground">{t("Behavior", "Verhalten")}</p>

                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={settings.confirm_before_apply}
                    onChange={(e) =>
                      updateSettings({ confirm_before_apply: e.target.checked })
                    }
                  />
                  <span className="text-sm">
                    {t("Confirm before applying changes to files", "Vor dem Anwenden von Änderungen an Dateien bestätigen")}
                  </span>
                </label>

                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={settings.enable_command_palette}
                    onChange={(e) =>
                      updateSettings({ enable_command_palette: e.target.checked })
                    }
                  />
                  <span className="text-sm">{t("Enable command palette (Ctrl+K)", "Befehlspalette aktivieren (Strg+K)")}</span>
                </label>

                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={settings.show_onboarding}
                    onChange={(e) =>
                      updateSettings({ show_onboarding: e.target.checked })
                    }
                  />
                  <span className="text-sm">{t("Show onboarding for new users", "Onboarding für neue Benutzer anzeigen")}</span>
                </label>

                <Button variant="outline" size="sm" onClick={() => {
                  localStorage.removeItem("onboarding_complete")
                  window.location.reload()
                }}>
                  {t("Restart onboarding tour", "Onboarding-Tour neu starten")}
                </Button>

                <label className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium">{t("Start with Windows", "Mit Windows starten")}</span>
                    <p className="text-xs text-muted-foreground">{t("Automatically scan for new images on startup", "Beim Start automatisch nach neuen Bildern scannen")}</p>
                  </div>
                <Switch checked={autoStart} onCheckedChange={async (v) => {
                    const previous = autoStart
                    setAutoStart(v)
                    try {
                      await setAutostart({ enable: v })
                    } catch (err) {
                      setAutoStart(previous)
                      trackError("settings.autostart", err)
                      toast("error", userFriendlyError(err).message)
                    }
                  }} />
                </label>
              </CardContent>
            </Card>
          )}

          {activeCategory === "library" && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Library", "Bibliothek")}</CardTitle>
                <CardDescription>
                  {t("Default source directory, media folder discovery, and cache settings.", "Standard-Quellverzeichnis, Erkennung von Medienordnern und Cache-Einstellungen.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {showQuickSetup && (
                  <div className="rounded-lg border border-blue-200 dark:border-blue-800/40 bg-blue-50/30 dark:bg-blue-950/30 p-3 mb-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-medium text-sm">{t("Quick Setup", "Schnell einrichten")}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {t("Set your default source directory and language to get started quickly.", "Lege dein Standard-Quellverzeichnis und die Sprache fest für einen schnellen Start.")}
                        </p>
                      </div>
                      <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => { setShowQuickSetup(false); localStorage.setItem("quick_setup_done", "true") }}>
                        <X className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Default source directory", "Standard-Quellverzeichnis")}</label>
                  <Input
                    type="text"
                    placeholder={t("e.g. C:\\Photos", "z.B. C:\\Fotos")}
                    value={defaultSourceDir}
                    onChange={(e) => {
                      setDefaultSourceDir(e.target.value)
                      validateField("default_source_dir", e.target.value)
                      localStorage.setItem("default_source_dir", e.target.value)
                    }}
                  />
                </div>

                <Button variant="outline" size="sm" onClick={handleScanMediaFolders} disabled={scanningFolders}>
                  <FolderSearch className="h-4 w-4 mr-2" />
                  {scanningFolders ? t("Scanning...", "Suche...") : t("Scan for media folders", "Nach Medienordnern suchen")}
                </Button>

                {discoveredFolders.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs text-muted-foreground">{t("Discovered folders:", "Gefundene Ordner:")}</p>
                    <div className="flex flex-wrap gap-2">
                      {discoveredFolders.map((folder) => (
                        <Badge
                          key={folder}
                          variant={folder === defaultSourceDir ? "default" : "secondary"}
                          className="cursor-pointer hover:opacity-80"
                          role="button"
                          tabIndex={0}
                          onClick={() => handleSetDefaultSource(folder)}
                          onKeyDown={(e) => e.key === "Enter" && handleSetDefaultSource(folder)}
                        >
                          {folder}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                <Separator />

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Cache", "Cache")}</label>
                  <p className="text-xs text-muted-foreground">
                    {t("Clear cached thumbnails and temporary files to free up disk space.", "Zwischengespeicherte Miniaturansichten und temporäre Dateien löschen, um Speicherplatz freizugeben.")}
                  </p>
                  <Button variant="outline" size="sm" onClick={async () => {
                    try {
                      await clearCache()
                      toast("success", t("Cache cleared", "Cache geleert"))
                    } catch (err) {
                      trackError("settings.clearCache", err)
                      toast("error", userFriendlyError(err).message)
                    }
                  }}>
                    {t("Clear cache", "Cache leeren")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {activeCategory === "faces" && (
            <Card>
              <CardHeader>
                <CardTitle>{t("Face Recognition", "Gesichtserkennung")}</CardTitle>
                <CardDescription>
                  {t("Configure face recognition tolerance, backend, and GPU acceleration.", "Toleranz, Backend und GPU-Beschleunigung für die Gesichtserkennung konfigurieren.")}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Tolerance", "Toleranz")}</label>
                  <Input
                    type="number"
                    min="0.1"
                    max="1.0"
                    step="0.05"
                    value={settings.face_recognition_tolerance}
                    onChange={(e) => {
                      const val = e.target.value
                      validateField("face_recognition_tolerance", val)
                      updateSettings({ face_recognition_tolerance: Number(val) })
                    }}
                    className={errors.face_recognition_tolerance ? "border-destructive" : ""}
                  />
                  {errors.face_recognition_tolerance && (
                    <p className="text-xs text-destructive">{errors.face_recognition_tolerance}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t("Lower values = stricter matching (0.1), higher values = more matches (1.0).", "Niedrigere Werte = strengerer Abgleich (0.1), höhere Werte = mehr Treffer (1.0).")}
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium">{t("Backend", "Backend")}</label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                    value={settings.face_recognition_backend}
                    onChange={(e) =>
                      updateSettings({ face_recognition_backend: e.target.value })
                    }
                  >
                    <option value="opencv">OpenCV</option>
                    <option value="dlib">dlib</option>
                    <option value="insightface">InsightFace</option>
                  </select>
                </div>

                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-input"
                    checked={settings.face_recognition_gpu}
                    onChange={(e) =>
                      updateSettings({ face_recognition_gpu: e.target.checked })
                    }
                  />
                  <span className="text-sm">{t("Enable GPU acceleration (requires CUDA)", "GPU-Beschleunigung aktivieren (benötigt CUDA)")}</span>
                </label>
              </CardContent>
            </Card>
          )}

          {activeCategory === "system" && (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => setDiagOpen(!diagOpen)}
                    className="text-left"
                    aria-expanded={diagOpen}
                  >
                    <CardTitle>{t("Diagnostics", "Diagnose")}</CardTitle>
                    <CardDescription>
                      {t("Python bridge health and environment information.", "Python-Bridge-Status und Umgebungsinformationen.")}
                    </CardDescription>
                  </button>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDiagOpen(true)
                        runDiag()
                      }}
                      disabled={diagLoading}
                    >
                      {diagLoading ? (
                        <span className="inline-flex items-center gap-1">
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-current"></div>
                          {t("Checking...", "Prüfe...")}
                        </span>
                      ) : t("Refresh", "Aktualisieren")}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDiagOpen(!diagOpen)}
                    >
                      {diagOpen ? t("Hide", "Verbergen") : t("Show", "Anzeigen")}
                    </Button>
                  </div>
                </div>
              </CardHeader>
              {diagOpen && (
                <CardContent>
                  {diagError && (
                    <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive mb-3">
                      {diagError}
                    </div>
                  )}

                  {diag ? (
                    <div className="space-y-3 text-sm">
                      <StatusRow
                        label={t("Python Reachable", "Python erreichbar")}
                        ok={pythonOk}
                        detail={diag.python_error}
                      />
                      <StatusRow
                        label={t("media_manager import", "media_manager Import")}
                        ok={diag.media_manager_import?.ok}
                        detail={diag.media_manager_import?.error}
                      />
                      <StatusRow
                        label={t("bridge_settings import", "bridge_settings Import")}
                        ok={diag.bridge_settings_import?.ok}
                        detail={diag.bridge_settings_import?.error}
                      />
                      <StatusRow
                        label={t("Settings file", "Einstellungsdatei")}
                        ok={diag.settings_file_exists}
                        detail={
                          diag.settings_file_exists
                            ? diag.settings_path
                            : `${t("Not found:", "Nicht gefunden:")} ${diag.settings_path}`
                        }
                      />

                      <Separator />

                      <p className="text-xs font-medium text-muted-foreground">
                        {t("Required Dependencies", "Erforderliche Abhängigkeiten")}
                      </p>
                      {diag.dependencies?.required.map((item) => (
                        <DependencyRow key={item.module} item={item} required />
                      ))}
                      {!diag.dependencies?.required.length && (
                        <p className="text-xs text-muted-foreground">{t("No dependency details reported.", "Keine Abhängigkeitsdetails gemeldet.")}</p>
                      )}

                      <p className="text-xs font-medium text-muted-foreground">
                        {t("Feature Dependencies", "Feature-Abhängigkeiten")}
                      </p>
                      {diag.dependencies?.features.map((item) => (
                        <DependencyRow key={item.module} item={item} />
                      ))}
                      <StatusRow
                        label={t("ExifTool", "ExifTool")}
                        ok={diag.exiftool?.ok ?? Boolean(diag.exiftool_version)}
                        detail={diag.exiftool?.version ?? diag.exiftool?.error ?? undefined}
                        warning
                      />

                      <Separator />

                      <InfoRow label={t("Python executable", "Python-Programm")} value={diag.python_exe} />
                      <InfoRow
                        label={t("Python version", "Python-Version")}
                        value={diag.python_version ?? "\u2014"}
                      />
                      <InfoRow label={t("Project root", "Projektstamm")} value={diag.project_root} />
                      <InfoRow
                        label={t("PYTHONPATH", "PYTHONPATH")}
                        value={diag.pythonpath_prepended || "\u2014"}
                      />
                      {diag.settings_path_override && (
                        <InfoRow
                          label={t("Settings path override", "Einstellungspfad-Override")}
                          value={diag.settings_path_override}
                        />
                      )}

                      <Separator />

                      <p className="text-xs font-medium text-muted-foreground">
                        {t("Environment Hints", "Umgebungshinweise")}
                      </p>
                      <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
                        <EnvHint
                          label="MEDIA_MANAGER_PYTHON"
                          value={diag.env_hints.MEDIA_MANAGER_PYTHON}
                        />
                        <EnvHint
                          label="VIRTUAL_ENV"
                          value={diag.env_hints.VIRTUAL_ENV}
                        />
                        <EnvHint
                          label="CONDA_PREFIX"
                          value={diag.env_hints.CONDA_PREFIX}
                        />
                        <EnvHint
                          label="PROJECT_ROOT"
                          value={diag.env_hints.MEDIA_MANAGER_PROJECT_ROOT}
                        />
                      </div>

                      <Separator />

                      <p className="text-xs font-medium text-muted-foreground">
                        {t("System", "System")}
                      </p>
                      <InfoRow label={t("Python version", "Python-Version")} value={diag.python_version ?? "\u2014"} />
                      <InfoRow label={t("ExifTool version", "ExifTool-Version")} value={diag.exiftool_version ?? "\u2014"} />
                      {diag.exiftool?.path && <InfoRow label={t("ExifTool path", "ExifTool-Pfad")} value={diag.exiftool.path} />}
                      <InfoRow label={t("CPU count", "CPU-Anzahl")} value={diag.system?.cpu_count != null ? String(diag.system.cpu_count) : "\u2014"} />
                      {diag.system?.disk_free_gb != null && (
                        <InfoRow
                          label={t("Disk free", "Speicher frei")}
                          value={`${diag.system.disk_free_gb} GB / ${diag.system.disk_total_gb} GB`}
                        />
                      )}
                      <StatusRow
                        label={t("OpenCV", "OpenCV")}
                        ok={diag.gpu?.opencv_dnn}
                        detail={diag.gpu?.opencv_version ?? undefined}
                      />
                      <StatusRow
                        label={t("CUDA", "CUDA")}
                        ok={diag.gpu?.cuda}
                        detail={diag.gpu?.recommendation ?? undefined}
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("Click Refresh to check Python bridge health.", "Klicken Sie Aktualisieren, um die Python-Bridge zu prüfen.")}
                    </p>
                  )}
                </CardContent>
              )}
            </Card>
          )}
        </div>
      </main>

      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Reset settings?", "Einstellungen zurücksetzen?")}</DialogTitle>
            <DialogDescription>
              {t(
                "Reset all settings to their default values. This cannot be undone.",
                "Alle Einstellungen auf die Standardwerte zurücksetzen. Das kann nicht rückgängig gemacht werden.",
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setResetDialogOpen(false)}>
              {t("Cancel", "Abbrechen")}
            </Button>
            <Button variant="destructive" size="sm" onClick={handleReset}>
              {t("Reset", "Zurücksetzen")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function StatusRow({
  label,
  ok,
  detail,
  warning = false,
}: {
  label: string
  ok?: boolean
  detail?: string
  warning?: boolean
}) {
  const dotClass = ok
    ? "bg-green-500 dark:bg-green-600"
    : warning
      ? "bg-amber-500 dark:bg-amber-600"
      : "bg-destructive"
  return (
    <div className="flex items-center gap-2">
      <span
        className={`inline-flex size-2 shrink-0 rounded-full ${dotClass}`}
      />
      <span className="font-medium">{label}</span>
      {detail && (
        <span className="truncate text-xs text-muted-foreground">
          {detail}
        </span>
      )}
    </div>
  )
}

function DependencyRow({ item, required = false }: { item: DiagnosticCheck; required?: boolean }) {
  return (
    <StatusRow
      label={`${item.name} (${item.module})`}
      ok={item.ok}
      warning={!required}
      detail={item.ok ? item.version ?? undefined : item.error}
    />
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="truncate font-mono text-xs">{value}</span>
    </div>
  )
}

function EnvHint({
  label,
  value,
}: {
  label: string
  value: string | null | undefined
}) {
  const t = useT()
  return (
    <div className="flex items-center gap-1.5">
      <span
        className={`inline-flex size-1.5 rounded-full ${
          value ? "bg-green-500 dark:bg-green-600" : "bg-muted-foreground/30"
        }`}
      />
      <span className="truncate">
        {label}={value ? t("set", "gesetzt") : t("\u2014", "\u2014")}
      </span>
    </div>
  )
}
