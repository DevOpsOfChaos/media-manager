import { useState, useCallback, useEffect, useMemo, useRef } from "react"
import { useT } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  tripPreview,
  tripApply,
  libraryBrowse,
  tripCatalogList,
  tripCatalogCreate,
  tripCatalogUpdate,
  tripCatalogDelete,
  tripCatalogPhotos,
  tripCatalogSuggest,
  type TripOptions,
  type TripPreviewResponse,
  type TripApplyResponse,
  type TripCatalogEntry,
  type TripSuggestion,
} from "@/lib/tauri-bridge"
import { useProgress } from "@/lib/progress-context"
import { convertFileSrc } from "@tauri-apps/api/core"
import { EmptyState } from "@/components/shared/EmptyState"
import { PageHeader } from "@/components/layout/PageHeader"
import { StepIndicator } from "@/components/shared/StepIndicator"
import { SuccessState } from "@/components/shared/SuccessState"
import { ErrorBanner } from "@/components/shared/ErrorBanner"
import { userFriendlyError, type FriendlyError } from "@/lib/error-utils"
import { useFirstRunHint } from "@/lib/use-first-run-hint"
import { loadFavorite, saveFavorite, hasFavorite } from "@/lib/favorites-store"
import { toast } from "@/lib/toast"
import { getDefaultSourceDir, saveSourceDir } from "@/lib/source-dir"
import {
  Plus,
  FolderOpen,
  Loader2,
  ImageOff,
  ChevronRight,
  Star,
  Map as MapIcon,
  Play,
  ChevronLeft,
  Check,
  X,
  Pencil,
  Trash2,
  Sparkles,
} from "lucide-react"
import { open } from "@tauri-apps/plugin-dialog"

// ── Wizard types (legacy date-range trip builder) ──

const STEPS = ["settings", "preview", "execute"] as const
type WizardStep = (typeof STEPS)[number]

interface TripEntry {
  name: string
  path: string
  fileCount: number
  thumbnail: string | null
}

function normalizeDirectory(value: string): string {
  return value.trim().replace(/[\\/]+$/, "")
}

function buildTripOptions(options: {
  dateFrom: string
  dateTo: string
  label: string
  mode: "hardlink" | "copy"
  sourceDirs: string[]
  targetRoot: string
}): TripOptions {
  return {
    source_dirs: options.sourceDirs.map(normalizeDirectory).filter(Boolean),
    target_root: normalizeDirectory(options.targetRoot),
    label: options.label.trim(),
    start_date: options.dateFrom,
    end_date: options.dateTo,
    use_hardlinks: options.mode === "hardlink",
  }
}

function buildTripOptionsSignature(options: TripOptions): string {
  return JSON.stringify({
    source_dirs: [...options.source_dirs].sort(),
    target_root: options.target_root,
    label: options.label,
    start_date: options.start_date,
    end_date: options.end_date,
    use_hardlinks: Boolean(options.use_hardlinks),
  })
}

// ── Trip Detail (filesystem-based, from legacy browse) ──

function TripDetailView({ trip, onBack }: { trip: TripEntry; onBack: () => void }) {
  const t = useT()
  const [files, setFiles] = useState<Array<{ path: string; name: string; suffix: string; size: number }>>([])
  const [loadingFiles, setLoadingFiles] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoadingFiles(true)
    libraryBrowse({ root_dir: trip.path })
      .then((r) => {
        if (!cancelled) {
          setFiles(r.files)
          setLoadingFiles(false)
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingFiles(false)
      })
    return () => {
      cancelled = true
    }
  }, [trip.path])

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={onBack}>
          {t("← Back", "← Zurück")}
        </Button>
        <h1 className="text-xl font-bold">{trip.name}</h1>
        <Badge variant="secondary">
          {trip.fileCount} {t("files", "Dateien")}
        </Badge>
      </div>
      {trip.thumbnail && (
        <img
          src={convertFileSrc(trip.thumbnail) || ""}
          alt={trip.name}
          className="w-full max-h-48 object-cover rounded-lg"
        />
      )}
      {loadingFiles ? (
        <div className="flex justify-center py-8">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2">
          {files.slice(0, 200).map((f, i) => (
            <div key={i} className="aspect-square bg-muted rounded overflow-hidden">
              {[".jpg", ".jpeg", ".png"].includes(f.suffix) ? (
                <img
                  src={convertFileSrc(f.path) || ""}
                  alt={f.name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-muted-foreground/30">
                  <FolderOpen className="w-8 h-8" />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Catalog Detail (DB-backed) ──

function CatalogTripDetail({
  trip,
  onBack,
  onRenamed,
}: {
  trip: TripCatalogEntry
  onBack: () => void
  onRenamed: (name: string) => void
}) {
  const t = useT()
  const [photos, setPhotos] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [nameValue, setNameValue] = useState(trip.name)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    tripCatalogPhotos(trip.id)
      .then((p) => {
        if (!cancelled) { setPhotos(p); setLoading(false) }
      })
      .catch(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [trip.id])

  const saveRename = async () => {
    const trimmed = nameValue.trim()
    if (!trimmed || trimmed === trip.name) { setEditing(false); return }
    try {
      await tripCatalogUpdate(trip.id, { name: trimmed })
    } catch (e) {
      toast("error", String(e).split("\n")[0].slice(0, 200))
    }
    onRenamed(trimmed)
    setEditing(false)
  }

  const dateRange = trip.start_date && trip.end_date
    ? `${trip.start_date} – ${trip.end_date}`
    : trip.start_date || trip.end_date || t("No date range", "Kein Datumsbereich")

  return (
    <div className="flex flex-col h-screen">
      <PageHeader title={trip.name}>
        <Button variant="ghost" size="sm" onClick={onBack}>{t("← Back", "← Zurück")}</Button>
        {editing ? (
          <div className="flex items-center gap-2">
            <Input
              ref={inputRef}
              value={nameValue}
              onChange={(e) => setNameValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void saveRename(); if (e.key === "Escape") setEditing(false) }}
              className="h-7 text-sm w-40"
              autoFocus
            />
            <Button size="sm" variant="ghost" onClick={() => void saveRename()}><Check className="size-4" /></Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}><X className="size-4" /></Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => { setEditing(true); setTimeout(() => inputRef.current?.select(), 50) }} title={t("Rename", "Umbenennen")}>
            <Pencil className="size-4" />
          </Button>
        )}
      </PageHeader>

      <div className="flex-1 overflow-auto px-6 py-4 space-y-4">
        <p className="text-sm text-muted-foreground">{dateRange}</p>
        {loading ? (
          <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin" /></div>
        ) : photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No photos in this trip.", "Keine Fotos in diesem Trip.")}</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2">
            {photos.slice(0, 300).map((p, i) => (
              <div key={i} className="aspect-square bg-muted rounded overflow-hidden">
                <img
                  src={convertFileSrc(p) || ""}
                  alt=""
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Suggestions banner ──

function SuggestionsBanner({
  suggestions,
  onAccept,
  onDismiss,
}: {
  suggestions: TripSuggestion[]
  onAccept: (s: TripSuggestion) => void
  onDismiss: () => void
}) {
  const t = useT()
  return (
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Sparkles className="size-4 text-primary" />
          {t("Suggested trips", "Vorschläge")}
        </div>
        <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={onDismiss}>
          {t("Dismiss", "Verwerfen")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((s, i) => (
          <div key={i} className="flex items-center gap-2 rounded-lg border bg-background px-3 py-1.5 text-xs">
            <span className="font-medium">{s.name}</span>
            <span className="text-muted-foreground">{s.start_date} – {s.end_date}</span>
            <span className="text-muted-foreground">{s.photos.length} {t("photos", "Fotos")}</span>
            <Button
              size="sm"
              variant="outline"
              className="h-5 px-2 text-xs"
              onClick={() => onAccept(s)}
            >
              {t("Add", "Hinzufügen")}
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Main page ──

export default function TripPage() {
  const t = useT()
  const { startProgress, updateProgress, finishProgress } = useProgress()

  // ── Catalog state ──
  const [catalogTrips, setCatalogTrips] = useState<TripCatalogEntry[]>([])
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [selectedCatalog, setSelectedCatalog] = useState<TripCatalogEntry | null>(null)
  const [suggestions, setSuggestions] = useState<TripSuggestion[]>([])
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false)
  const [newTripName, setNewTripName] = useState("")
  const [showNewForm, setShowNewForm] = useState(false)

  // ── Legacy filesystem browse state ──
  const [tripsRoot, setTripsRoot] = useState(
    () => localStorage.getItem("trips_root") || localStorage.getItem("default_source_dir") || ""
  )
  const [trips, setTrips] = useState<TripEntry[]>([])
  const [loadingTrips, setLoadingTrips] = useState(false)
  const [wizardStep, setWizardStep] = useState<WizardStep | null>(null)
  const [sourceDirs, setSourceDirs] = useState<string[]>(() => [getDefaultSourceDir()])
  const [targetRoot, setTargetRoot] = useState("")
  const [label, setLabel] = useState("")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [mode, setMode] = useState<"hardlink" | "copy">("hardlink")
  const [preview, setPreview] = useState<TripPreviewResponse | null>(null)
  const [previewSignature, setPreviewSignature] = useState<string | null>(null)
  const [result, setResult] = useState<TripApplyResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<FriendlyError | null>(null)
  const [isFavorite, setIsFavorite] = useState(() => hasFavorite("trip"))
  const [showHint, dismissHint] = useFirstRunHint("trip")
  const [selectedTrip, setSelectedTrip] = useState<TripEntry | null>(null)

  // ── Catalog load ──
  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true)
    try {
      const trips = await tripCatalogList()
      setCatalogTrips(trips)
      // Fetch suggestions using photo paths from catalog (best-effort)
      if (trips.length === 0) {
        const allPaths: string[] = []
        const r = await tripCatalogSuggest(allPaths).catch(() => [])
        setSuggestions(r)
      }
    } catch {
      /* bridge unavailable in browser preview */
    } finally {
      setCatalogLoading(false)
    }
  }, [])

  useEffect(() => { void loadCatalog() }, [loadCatalog])

  const handleCreateCatalogTrip = async () => {
    const trimmed = newTripName.trim()
    if (!trimmed) return
    try {
      await tripCatalogCreate({ name: trimmed, start_date: null, end_date: null, cover_path: null })
    } catch (e) {
      setError({ message: String(e).split("\n")[0].slice(0, 200), suggestion: null })
      return
    }
    setNewTripName("")
    setShowNewForm(false)
    void loadCatalog()
  }

  const handleDeleteCatalogTrip = async (trip: TripCatalogEntry) => {
    if (!confirm(t(`Delete "${trip.name}"?`, `"${trip.name}" löschen?`))) return
    try {
      await tripCatalogDelete(trip.id)
    } catch (e) {
      toast("error", String(e).split("\n")[0].slice(0, 200))
      return
    }
    if (selectedCatalog?.id === trip.id) setSelectedCatalog(null)
    void loadCatalog()
  }

  const handleAcceptSuggestion = async (s: TripSuggestion) => {
    try {
      await tripCatalogCreate({ name: s.name, start_date: s.start_date, end_date: s.end_date, cover_path: s.photos[0] ?? null })
    } catch (e) {
      toast("error", String(e).split("\n")[0].slice(0, 200))
      return
    }
    setSuggestions((prev) => prev.filter((x) => x !== s))
    void loadCatalog()
  }

  // ── Legacy filesystem ──
  const currentOptions = useMemo(
    () => buildTripOptions({ dateFrom, dateTo, label, mode, sourceDirs, targetRoot }),
    [dateFrom, dateTo, label, mode, sourceDirs, targetRoot]
  )
  const currentOptionsSignature = useMemo(() => buildTripOptionsSignature(currentOptions), [currentOptions])
  const previewIsCurrent = previewSignature === currentOptionsSignature

  useEffect(() => {
    const fav = loadFavorite("trip")
    if (fav && !tripsRoot) {
      if (fav.tripsRoot) setTripsRoot(fav.tripsRoot as string)
    }
  }, [])

  const loadTrips = useCallback(async () => {
    const normalizedTripsRoot = normalizeDirectory(tripsRoot)
    if (!normalizedTripsRoot) { setTrips([]); return }
    setLoadingTrips(true)
    try {
      const result = await libraryBrowse({ root_dir: normalizedTripsRoot, max_depth: 1 })
      const tripMap = new Map<string, { files: number; thumb: string | null }>()
      for (const f of result.files || []) {
        const parts = f.relative.replace(/\\/g, "/").split("/")
        if (parts.length < 2) continue
        const tripName = parts[0] || "unknown"
        if (!tripMap.has(tripName)) tripMap.set(tripName, { files: 0, thumb: null })
        const tr = tripMap.get(tripName)!
        tr.files++
        if (!tr.thumb && [".jpg", ".jpeg", ".png"].includes(f.suffix)) tr.thumb = f.path
      }
      const entries: TripEntry[] = []
      for (const [name, info] of tripMap) {
        entries.push({ name, path: `${normalizedTripsRoot}/${name}`, fileCount: info.files, thumbnail: info.thumb })
      }
      entries.sort((a, b) => b.name.localeCompare(a.name))
      setTrips(entries)
    } catch { /* ignore */ }
    finally { setLoadingTrips(false) }
  }, [tripsRoot])

  useEffect(() => { void loadTrips() }, [loadTrips])

  useEffect(() => {
    if (!preview) return
    if (previewIsCurrent) return
    setResult(null)
  }, [preview, previewIsCurrent])

  const addSourceDir = () => setSourceDirs((prev) => [...prev, ""])
  const removeSourceDir = (i: number) => setSourceDirs((prev) => prev.filter((_, idx) => idx !== i))
  const setSourceDir = (i: number, val: string) => {
    setSourceDirs((prev) => prev.map((d, idx) => (idx === i ? val : d)))
    if (i === 0) saveSourceDir(val, false)
  }

  const computedTotalSizeGb = (): string => {
    if (!preview) return "—"
    const totalBytes = preview.entries.reduce((sum, e) => sum + (e.size_bytes || 0), 0)
    return (totalBytes / (1024 * 1024 * 1024)).toFixed(1)
  }

  const runPreview = async () => {
    if (currentOptions.source_dirs.length === 0) {
      setError({ message: t("At least one source directory required", "Mindestens ein Quellverzeichnis erforderlich"), suggestion: null })
      return
    }
    if (!currentOptions.target_root) {
      setError({ message: t("Target root required", "Zielverzeichnis erforderlich"), suggestion: null })
      return
    }
    if (!currentOptions.label) {
      setError({ message: t("Trip label required", "Reisebezeichnung erforderlich"), suggestion: null })
      return
    }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError({ message: t("Start date must be before end date", "Das Startdatum muss vor dem Enddatum liegen"), suggestion: null })
      return
    }
    setLoading(true); setError(null); setPreview(null)
    startProgress(t("Building trip preview...", "Erstelle Reise-Vorschau..."), 100)
    try {
      const r = await tripPreview(currentOptions)
      updateProgress(100)
      setPreview(r)
      setPreviewSignature(currentOptionsSignature)
      setWizardStep("preview")
    } catch (e) {
      setError(userFriendlyError(e))
    } finally {
      setTimeout(() => finishProgress(), 500)
      setLoading(false)
    }
  }

  const runApply = async () => {
    if (!preview || preview.planned_count === 0 || !previewIsCurrent) return
    setLoading(true); setError(null)
    startProgress(t("Creating trip...", "Reise wird erstellt..."), preview.planned_count)
    try {
      const r = await tripApply(currentOptions)
      updateProgress(preview.planned_count)
      setResult(r)
      setWizardStep("execute")
      setTripsRoot(currentOptions.target_root)
      localStorage.setItem("trips_root", currentOptions.target_root)
    } catch (e) {
      setError(userFriendlyError(e))
    } finally {
      setTimeout(() => finishProgress(), 500)
      setLoading(false)
    }
  }

  const startOver = () => {
    setWizardStep("settings"); setPreview(null); setPreviewSignature(null); setResult(null); setError(null)
  }

  const exitWizard = () => {
    setWizardStep(null); setPreview(null); setPreviewSignature(null); setResult(null); setError(null)
    setSourceDirs([getDefaultSourceDir()]); setLabel(""); setDateFrom(""); setDateTo(""); setMode("hardlink")
  }

  // ── Routing: detail views ──

  if (selectedCatalog) {
    return (
      <CatalogTripDetail
        trip={selectedCatalog}
        onBack={() => setSelectedCatalog(null)}
        onRenamed={(name) => {
          setSelectedCatalog((prev) => prev ? { ...prev, name } : prev)
          setCatalogTrips((prev) => prev.map((t) => t.id === selectedCatalog.id ? { ...t, name } : t))
        }}
      />
    )
  }

  if (selectedTrip) {
    return <TripDetailView trip={selectedTrip} onBack={() => setSelectedTrip(null)} />
  }

  if (wizardStep) {
    const dateRangeStr = dateFrom && dateTo ? `${dateFrom} — ${dateTo}` : "—"

    const browseDirectory = async (setter: (value: string) => void) => {
      try {
        const selected = await open({ directory: true, multiple: false, title: t("Select directory", "Verzeichnis auswählen") })
        if (selected && typeof selected === "string") setter(selected)
      } catch { /* unavailable outside Tauri */ }
    }

    if (wizardStep === "settings") {
      return (
        <div className="max-w-5xl mx-auto p-6 space-y-6">
          <StepIndicator steps={[
            { id: "settings", label: t("Settings", "Einstellungen"), active: true },
            { id: "preview", label: t("Preview", "Vorschau") },
            { id: "execute", label: t("Execute", "Ausführen") },
          ]} />
          <Card>
            <CardHeader><CardTitle>{t("1. Source directories", "1. Quellverzeichnisse")}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {sourceDirs.map((dir, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={dir} onChange={(e) => setSourceDir(i, e.target.value)} placeholder={t("G:\\Photos", "G:\\Fotos")} className="text-sm" />
                  <Button variant="outline" size="sm" onClick={() => void browseDirectory((v) => setSourceDir(i, v))}>
                    {t("Browse", "Durchsuchen")}
                  </Button>
                  {sourceDirs.length > 1 && (
                    <Button variant="ghost" size="icon" onClick={() => removeSourceDir(i)} aria-label={t("Remove", "Entfernen")}>
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={addSourceDir}>
                + {t("Add source", "Quelle hinzufügen")}
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{t("2. Target & Label", "2. Ziel & Bezeichnung")}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <div className="flex gap-2">
                <Input value={targetRoot} onChange={(e) => setTargetRoot(e.target.value)} placeholder="G:\\Trips" className="text-sm" />
                <Button variant="outline" size="sm" onClick={() => void browseDirectory(setTargetRoot)}>{t("Browse", "Durchsuchen")}</Button>
              </div>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Italy 2024" className="text-sm" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{t("3. Date Range & Mode", "3. Zeitraum & Modus")}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="text-sm" />
                <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="text-sm" />
              </div>
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "hardlink"} onChange={() => setMode("hardlink")} />
                  {t("Hardlinks", "Hardlinks")}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === "copy"} onChange={() => setMode("copy")} />
                  {t("Copy", "Kopieren")}
                </label>
              </div>
            </CardContent>
          </Card>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exitWizard}>
              <ChevronLeft className="h-4 w-4 mr-1" /> {t("Back to list", "Zurück zur Liste")}
            </Button>
            <Button onClick={() => void runPreview()} className="flex-1" size="lg" disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Play className="h-4 w-4 mr-2" />}
              {t("Preview", "Vorschau")}
            </Button>
          </div>
        </div>
      )
    }

    if (wizardStep === "preview" && preview) {
      return (
        <div className="max-w-5xl mx-auto p-6 space-y-6">
          <PageHeader title={t("Trip Preview", "Reise-Vorschau")}>
            <Button variant="outline" size="sm" onClick={() => setWizardStep("settings")}>
              <ChevronLeft className="h-4 w-4 mr-1" /> {t("Back", "Zurück")}
            </Button>
          </PageHeader>
          <StepIndicator steps={[
            { id: "settings", label: t("Settings", "Einstellungen"), done: true },
            { id: "preview", label: t("Preview", "Vorschau"), active: true },
            { id: "execute", label: t("Execute", "Ausführen") },
          ]} />
          <div className="grid grid-cols-3 gap-2">
            <Card className="text-center p-3">
              <p className="text-xl font-bold text-green-600">{preview.planned_count.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">{t("Files", "Dateien")}</p>
            </Card>
            <Card className="text-center p-3">
              <p className="text-xl font-bold">{computedTotalSizeGb()}</p>
              <p className="text-xs text-muted-foreground">GB</p>
            </Card>
            <Card className="text-center p-3">
              <p className="text-xl font-bold">{dateRangeStr}</p>
              <p className="text-xs text-muted-foreground">{t("Period", "Zeitraum")}</p>
            </Card>
          </div>
          {error && <ErrorBanner message={error.message} suggestion={error.suggestion} />}
          {preview && !previewIsCurrent && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/20 dark:text-amber-200">
              {t("Options changed after the last preview. Run preview again before creating the trip.", "Die Optionen wurden nach der letzten Vorschau geändert. Führe die Vorschau erneut aus, bevor du die Reise erstellst.")}
            </div>
          )}
          <Button onClick={() => void runApply()} disabled={loading || preview.planned_count === 0 || !previewIsCurrent} className="w-full" size="lg">
            {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Check className="h-4 w-4 mr-2" />}
            {t("Create Trip", "Reise erstellen")}
          </Button>
        </div>
      )
    }

    if (wizardStep === "execute" && result) {
      return (
        <div className="max-w-5xl mx-auto p-6 space-y-6">
          <PageHeader title={t("Complete!", "Fertig!")} />
          <StepIndicator steps={[
            { id: "settings", label: t("Settings", "Einstellungen"), done: true },
            { id: "preview", label: t("Preview", "Vorschau"), done: true },
            { id: "execute", label: t("Execute", "Ausführen"), active: true },
          ]} />
          <SuccessState
            message={t("Trip created!", "Reise erstellt!")}
            action={
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  {result.linked_count > 0 && `${result.linked_count} ${t("linked", "verknüpft")}`}
                  {result.linked_count > 0 && result.copied_count > 0 && ", "}
                  {result.copied_count > 0 && `${result.copied_count} ${t("copied", "kopiert")}`}
                </p>
                <div className="flex gap-2 justify-center">
                  <Button onClick={startOver} variant="outline" size="sm">{t("Create another", "Weitere erstellen")}</Button>
                  <Button onClick={exitWizard} variant="default" size="sm">
                    <ChevronRight className="h-4 w-4 ml-1" /> {t("View trips", "Reisen ansehen")}
                  </Button>
                </div>
              </div>
            }
          />
        </div>
      )
    }
  }

  // ── Main catalog + filesystem list ──

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6 pb-24">

      <PageHeader
        title={t("Trips", "Reisen")}
        subtitle={t("Your trip collections.", "Ihre Reisesammlungen.")}
      >
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setWizardStep("settings")
              setPreview(null); setPreviewSignature(null); setResult(null); setError(null)
              setSourceDirs([getDefaultSourceDir()]); setTargetRoot(tripsRoot); setLabel(""); setDateFrom(""); setDateTo(""); setMode("hardlink")
            }}
          >
            <FolderOpen className="w-4 h-4 mr-1" /> {t("Build from files", "Aus Dateien")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => { saveFavorite("trip", { tripsRoot }); setIsFavorite(true) }}
            className="text-xs"
          >
            <Star className={`h-3 w-3 mr-1 ${isFavorite ? "fill-yellow-500 text-yellow-500 dark:fill-yellow-400 dark:text-yellow-400" : ""}`} />
            {isFavorite ? t("Saved", "Gespeichert") : t("Favorite", "Favorit")}
          </Button>
        </div>
      </PageHeader>

      {showHint && (
        <div data-hint className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/30 rounded-lg p-3 text-sm">
          <p>{t("Create and manage trip collections. Add trips with the + button below, or build one from photos using 'Build from files'.", "Erstelle und verwalte Reisesammlungen. Füge Trips mit dem +-Button hinzu oder baue einen aus Fotos mit 'Aus Dateien'.")}</p>
          <button onClick={dismissHint} className="text-xs text-blue-500 dark:text-blue-400 mt-1 hover:underline">{t("Got it", "Verstanden")}</button>
        </div>
      )}

      {/* Suggestions banner */}
      {!suggestionsDismissed && suggestions.length > 0 && (
        <SuggestionsBanner
          suggestions={suggestions}
          onAccept={(s) => void handleAcceptSuggestion(s)}
          onDismiss={() => setSuggestionsDismissed(true)}
        />
      )}

      {/* Catalog trips */}
      {catalogLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="aspect-video rounded-xl bg-zinc-100 dark:bg-zinc-800 animate-pulse" />
          ))}
        </div>
      ) : catalogTrips.length > 0 ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
          {catalogTrips.map((trip) => (
            <div
              key={trip.id}
              className="group relative rounded-xl overflow-hidden bg-zinc-100 dark:bg-zinc-800 cursor-pointer hover:ring-2 hover:ring-primary transition-all"
              onClick={() => setSelectedCatalog(trip)}
            >
              {/* 16:9 cover */}
              <div className="aspect-video bg-gradient-to-br from-blue-100 to-sky-200 dark:from-blue-900/30 dark:to-sky-900/30 flex items-center justify-center overflow-hidden">
                {trip.cover_path ? (
                  <img src={convertFileSrc(trip.cover_path) || ""} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-4xl select-none">✈️</span>
                )}
              </div>
              <div className="px-3 py-2">
                <p className="font-medium text-sm truncate">{trip.name}</p>
                {(trip.start_date || trip.end_date) && (
                  <p className="text-xs text-muted-foreground">
                    {trip.start_date ?? ""}{trip.end_date && trip.end_date !== trip.start_date ? ` – ${trip.end_date}` : ""}
                  </p>
                )}
                {trip.photo_count !== undefined && (
                  <p className="text-xs text-muted-foreground">{trip.photo_count} {t("photos", "Fotos")}</p>
                )}
              </div>
              <button
                className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/40 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                onClick={(e) => { e.stopPropagation(); void handleDeleteCatalogTrip(trip) }}
                aria-label={t("Delete trip", "Trip löschen")}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Legacy filesystem trips (from tripsRoot browser) */}
      {tripsRoot && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">
              {t("Filesystem trips", "Dateisystem-Trips")}
            </p>
            <div className="flex-1 h-px bg-border" />
            <Input
              value={tripsRoot}
              onChange={(e) => { setTripsRoot(e.target.value); localStorage.setItem("trips_root", e.target.value) }}
              placeholder={t("Trips root directory", "Reise-Stammverzeichnis")}
              className="text-xs w-48"
            />
            <Button
              onClick={() =>
                void open({ directory: true, multiple: false, title: t("Select directory", "Verzeichnis auswählen") })
                  .then((selected) => {
                    if (selected && typeof selected === "string") {
                      setTripsRoot(selected)
                      localStorage.setItem("trips_root", selected)
                    }
                  })
                  .catch(() => undefined)
              }
              variant="outline"
              size="sm"
            >
              {t("Browse", "Durchsuchen")}
            </Button>
            <Button onClick={() => void loadTrips()} variant="outline" size="sm" disabled={!tripsRoot || loadingTrips}>
              {loadingTrips ? <Loader2 className="w-4 h-4 animate-spin" /> : t("Refresh", "Aktualisieren")}
            </Button>
          </div>

          {trips.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {trips.map((trip) => (
                <Card
                  key={trip.name}
                  className="overflow-hidden cursor-pointer hover:border-primary/50 transition-colors"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedTrip(trip)}
                  onKeyDown={(e) => e.key === "Enter" && setSelectedTrip(trip)}
                >
                  <div className="aspect-video bg-muted relative overflow-hidden">
                    {trip.thumbnail ? (
                      <img src={convertFileSrc(trip.thumbnail) || ""} alt={trip.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <ImageOff className="w-10 h-10 text-muted-foreground/30" />
                      </div>
                    )}
                  </div>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium">{trip.name}</p>
                        <p className="text-xs text-muted-foreground">{trip.fileCount} {t("files", "Dateien")}</p>
                      </div>
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : !loadingTrips && tripsRoot ? (
            <p className="text-sm text-muted-foreground">{t("No trips found in this directory.", "Keine Trips in diesem Verzeichnis gefunden.")}</p>
          ) : null}
        </div>
      )}

      {catalogTrips.length === 0 && !catalogLoading && trips.length === 0 && (
        <EmptyState
          icon={MapIcon}
          title={t("No trips yet", "Noch keine Reisen")}
          description={t("Tap + to create your first trip.", "Tippe auf +, um deinen ersten Trip zu erstellen.")}
        />
      )}

      {/* FAB: New trip */}
      <div className="fixed bottom-6 right-6 flex flex-col items-end gap-2">
        {showNewForm && (
          <div className="flex items-center gap-2 bg-background border rounded-xl shadow-lg px-3 py-2">
            <Input
              value={newTripName}
              onChange={(e) => setNewTripName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handleCreateCatalogTrip(); if (e.key === "Escape") setShowNewForm(false) }}
              placeholder={t("Trip name", "Trip-Name")}
              className="h-8 text-sm w-40"
              autoFocus
            />
            <Button size="sm" onClick={() => void handleCreateCatalogTrip()} disabled={!newTripName.trim()}>
              <Check className="size-4" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowNewForm(false)}>
              <X className="size-4" />
            </Button>
          </div>
        )}
        <Button
          size="icon"
          className="size-14 rounded-full shadow-lg"
          onClick={() => setShowNewForm((prev) => !prev)}
          aria-label={t("New trip", "Neuer Trip")}
        >
          <Plus className="size-6" />
        </Button>
      </div>
    </div>
  )
}
