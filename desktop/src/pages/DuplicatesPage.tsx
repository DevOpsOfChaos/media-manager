import { useState, useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { useSimulatedProgress } from "@/lib/use-simulated-progress"
import { duplicateScan, similarImagesScan, duplicatesApply, isTauriAppAvailable } from "@/lib/tauri-bridge"
import { userFriendlyError } from "@/lib/error-utils"
import { toast } from "@/lib/toast"
import { WizardContainer } from "@/components/shared/WizardContainer"
import { SourceDetector } from "@/components/shared/SourceDetector"
import { PreCheckPanel } from "@/components/shared/PreCheckPanel"
import { ExecutionProgress } from "@/components/shared/ExecutionProgress"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Check, RotateCcw, Scan, Trash2, ChevronRight, Zap, Star } from "lucide-react"
import { ErrorBanner } from "@/components/shared/ErrorBanner"
import type { ExactDuplicateGroup } from "@/types"

// ── Types ──

type DupMode = "exact" | "phash" | "cnn"

/** Unified group format for display — normalised from both exact and similar results */
interface DisplayGroup {
  id: string
  files: Array<{ path: string; size: number; width?: number; height?: number }>
}

// ── Helpers ──

const DUP_PHASES = [
  { nameEn: "Scanning files...", nameDe: "Dateien werden gescannt...", endAt: 15, increment: 1.5 },
  { nameEn: "Sample fingerprinting...", nameDe: "Sample-Fingerprinting...", endAt: 50, increment: 1 },
  { nameEn: "Full hashing...", nameDe: "Vollständiges Hashing...", endAt: 85, increment: 0.5 },
  { nameEn: "Byte comparison...", nameDe: "Byte-Vergleich...", endAt: 98, increment: 0.3 },
]

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function toSizeBytes(value: string): number | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const numeric = Number(trimmed)
  if (!Number.isFinite(numeric) || numeric < 0) return undefined
  return Math.floor(numeric * 1024)
}

/** Pick the recommended keeper: highest resolution if available, else largest file, else first. */
function bestFile(files: DisplayGroup["files"]): string {
  const byResolution = [...files].sort((a, b) => {
    const aRes = (a.width ?? 0) * (a.height ?? 0)
    const bRes = (b.width ?? 0) * (b.height ?? 0)
    if (bRes !== aRes) return bRes - aRes
    return b.size - a.size
  })
  return byResolution[0]?.path ?? files[0].path
}

function basename(path: string) {
  return path.split(/[/\\]/).pop() ?? path
}

// ── Mode selector ──

const ModeSelector = ({ value, onChange }: { value: DupMode; onChange: (m: DupMode) => void }) => {
  const t = useT()
  const modes: { key: DupMode; en: string; de: string; desc_en: string; desc_de: string }[] = [
    { key: "exact",  en: "Exact",          de: "Exakt",            desc_en: "Identical bytes (fast)",                 desc_de: "Identische Dateien (schnell)" },
    { key: "phash",  en: "Near-duplicate", de: "Fast gleich",      desc_en: "Cropped, resized, converted",            desc_de: "Beschnitten, skaliert, konvertiert" },
    { key: "cnn",    en: "Scene-similar",  de: "Ähnliche Szene",   desc_en: "Same moment, different shot (slow)",     desc_de: "Gleicher Moment, anderes Foto (langsam)" },
  ]
  return (
    <div className="flex gap-2 flex-wrap">
      {modes.map(m => (
        <button
          key={m.key}
          type="button"
          onClick={() => onChange(m.key)}
          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            value === m.key
              ? "bg-primary text-primary-foreground"
              : "bg-secondary text-secondary-foreground hover:bg-accent"
          }`}
          title={t(m.desc_en, m.desc_de)}
        >
          {t(m.en, m.de)}
        </button>
      ))}
    </div>
  )
}

// ── Duplicate group card ──

const DuplicateGroupCard = ({
  group,
  keeperPath,
  onKeep,
}: {
  group: DisplayGroup
  keeperPath: string
  onKeep: (path: string) => void
}) => {
  const t = useT()
  const auto = bestFile(group.files)

  return (
    <div className="border border-border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {group.files.length} {t("files", "Dateien")}
        </span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => onKeep(auto)}
          className="text-xs"
        >
          <Star className="h-3 w-3 mr-1" />
          {t("Keep best", "Bestes behalten")}
        </Button>
      </div>
      {/* Auto-recommendation chip */}
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Check className="h-3 w-3 text-primary flex-shrink-0" />
        {t("Recommended:", "Empfohlen:")}
        <span className="font-medium text-foreground truncate max-w-[200px]">
          {basename(auto)}
          {group.files.find(f => f.path === auto)?.width
            ? ` (${group.files.find(f => f.path === auto)!.width}×${group.files.find(f => f.path === auto)!.height})`
            : ""}
        </span>
        {auto === keeperPath && (
          <Badge variant="default" className="text-[10px] py-0 px-1.5">
            {t("keeper", "Behalten")}
          </Badge>
        )}
      </div>
      {/* Side-by-side files */}
      <div className="flex gap-3 overflow-x-auto pb-1">
        {group.files.map((file) => {
          const isKeeper = file.path === keeperPath
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onKeep(file.path)}
              className={`flex-shrink-0 rounded-lg overflow-hidden border-2 text-left transition-all ${
                isKeeper
                  ? "border-primary ring-1 ring-primary/30"
                  : "border-border hover:border-primary/50"
              }`}
            >
              {/* Thumbnail placeholder — real thumbs require a follow-up thumbnail bridge */}
              <div className="w-36 h-36 bg-muted flex items-center justify-center">
                {isKeeper && <Check className="h-6 w-6 text-primary" />}
              </div>
              <div className="px-2 py-1 space-y-0.5 max-w-[144px]">
                <p className="text-xs font-medium truncate">{basename(file.path)}</p>
                <p className="text-[10px] text-muted-foreground">
                  {formatSize(file.size)}
                  {file.width ? ` · ${file.width}×${file.height}` : ""}
                </p>
                {isKeeper && (
                  <p className="text-[10px] text-primary font-semibold">
                    {t("★ keep", "★ behalten")}
                  </p>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── Page ──

export default function DuplicatesPage() {
  const t = useT()
  const navigate = useNavigate()
  const { phase, progress, log, start: startSim, complete: completeSim } = useSimulatedProgress(DUP_PHASES)

  const [sourceDir, setSourceDir] = useState("")
  const [mode, setMode] = useState<DupMode>("exact")
  const [minSize, setMinSize] = useState("")
  const [maxSize, setMaxSize] = useState("")
  const [useFastMode, setUseFastMode] = useState(true)

  // Unified display groups (normalised from exact or similar results)
  const [displayGroups, setDisplayGroups] = useState<DisplayGroup[]>([])
  // Keeper per group (path of the file to keep)
  const [keepers, setKeepers] = useState<Record<string, string>>({})
  // Accepted groups (keeper decided)
  const [accepted, setAccepted] = useState<Set<string>>(new Set())

  // Legacy exact groups needed for the apply step
  const [exactGroups, setExactGroups] = useState<ExactDuplicateGroup[]>([])
  const [liveGroups, setLiveGroups] = useState<unknown[]>([])
  const [scanning, setScanning] = useState(false)
  const [hasScan, setHasScan] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showSuccess, setShowSuccess] = useState(false)
  const [deletedCount, setDeletedCount] = useState(0)

  const minSizeBytes = toSizeBytes(minSize)
  const maxSizeBytes = toSizeBytes(maxSize)

  const resetScanState = () => {
    setDisplayGroups([])
    setKeepers({})
    setAccepted(new Set())
    setExactGroups([])
    setLiveGroups([])
    setDeletedCount(0)
    setShowSuccess(false)
    setHasScan(false)
  }

  useEffect(() => {
    resetScanState()
    setError(null)
  }, [mode, minSize, maxSize, useFastMode])

  useEffect(() => {
    if (!isTauriAppAvailable()) return
    let unlisten: (() => void) | undefined
    const setup = async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event")
        unlisten = await listen<unknown>("early-duplicate", (e) => {
          setLiveGroups((prev) => [...prev, e.payload])
        })
      } catch {
        unlisten = undefined
      }
    }
    void setup()
    return () => { unlisten?.() }
  }, [])

  const updateSourceDir = (path: string) => {
    setSourceDir(path)
    resetScanState()
    setError(null)
  }

  const validateScanConfig = (): boolean => {
    if (!sourceDir.trim()) {
      setError(t("Select a source directory before scanning.", "Wähle vor dem Scan ein Quellverzeichnis."))
      return false
    }
    if (minSizeBytes !== undefined && maxSizeBytes !== undefined && minSizeBytes > maxSizeBytes) {
      setError(t("Minimum size cannot be larger than maximum size.", "Minimale Größe darf nicht größer als maximale Größe sein."))
      return false
    }
    return true
  }

  const runScan = async () => {
    if (!validateScanConfig()) return
    setScanning(true)
    setError(null)
    resetScanState()
    startSim()
    try {
      const baseConfig = {
        source_dirs: [sourceDir],
        include_patterns: [] as string[],
        exclude_patterns: [] as string[],
        min_size_bytes: minSizeBytes,
        max_size_bytes: maxSizeBytes,
        use_date_prefilter: useFastMode,
        fast: useFastMode,
      }

      if (mode === "exact") {
        const r = await duplicateScan(baseConfig)
        const groups = r.exact_groups ?? []
        setExactGroups(groups)
        // Normalise to DisplayGroup
        const disp: DisplayGroup[] = groups.map((g, i) => ({
          id: g.full_digest || String(i),
          files: g.files.map((p: string) => ({ path: p, size: g.file_size })),
        }))
        setDisplayGroups(disp)
        // Auto-set keepers to recommended
        const k: Record<string, string> = {}
        for (const dg of disp) {
          k[dg.id] = bestFile(dg.files)
        }
        setKeepers(k)
        setHasScan(true)
        completeSim()
        toast("success", t(
          `Found ${groups.length} duplicate groups`,
          `${groups.length} Duplikatgruppen gefunden`,
        ))
      } else {
        // phash: max_distance 6 (perceptual); cnn: max_distance 10 (more permissive — no CNN backend yet)
        const r = await similarImagesScan({
          ...baseConfig,
          hash_size: 8,
          max_distance: mode === "cnn" ? 10 : 6,
          max_images: 500,
          max_pairs: 150_000,
        })
        const groups = r.similar_groups ?? []
        // Normalise SimilarImageGroup → DisplayGroup
        const disp: DisplayGroup[] = groups.map((g, i) => {
          const anchor = { path: g.anchor_path, size: 0, width: undefined as number | undefined, height: undefined as number | undefined }
          const members = g.members.map(m => ({
            path: m.path,
            size: 0,
            width: m.width || undefined,
            height: m.height || undefined,
          }))
          return {
            id: `${g.anchor_path}-${i}`,
            files: [anchor, ...members],
          }
        })
        setDisplayGroups(disp)
        const k: Record<string, string> = {}
        for (const dg of disp) {
          // ponytail: anchor IS the keeper for phash/cnn — bestFile() sorts on size*resolution=0 for anchor, giving wrong results
          k[dg.id] = dg.files[0].path  // files[0] is always the anchor (added first above)
        }
        setKeepers(k)
        setHasScan(true)
        completeSim()
        toast(
          r.guardrail?.blocked ? "info" : "success",
          r.guardrail?.blocked
            ? t("Scan was limited by a safety guardrail.", "Scan wurde durch eine Sicherheitsgrenze begrenzt.")
            : t(`Found ${groups.length} duplicate groups`, `${groups.length} Duplikatgruppen gefunden`),
        )
      }
    } catch (e: unknown) {
      setError(userFriendlyError(e).message || String(e))
      completeSim()
    } finally {
      setScanning(false)
    }
  }

  const setGroupKeeper = (groupId: string, path: string) => {
    setKeepers(k => ({ ...k, [groupId]: path }))
    setAccepted(a => new Set([...a, groupId]))
  }

  const acceptAll = () => {
    // Accept all groups with current (auto) keepers
    setAccepted(new Set(displayGroups.map(g => g.id)))
  }

  const handleApply = async () => {
    // Fix: phash/cnn apply silently no-ops in the bridge (synthetic group IDs never match scanned groups)
    if (mode !== "exact") {
      setError(t(
        "Apply is not yet supported for Near-duplicate / Scene-similar mode. Please use Exact mode to delete duplicates, or manually delete files.",
        "Anwenden wird für Ähnlichkeitsmodus noch nicht unterstützt. Bitte verwende den Exakt-Modus oder lösche Dateien manuell.",
      ))
      return
    }

    const toRemove: string[] = []
    for (const g of displayGroups) {
      if (!accepted.has(g.id)) continue
      const keep = keepers[g.id]
      for (const f of g.files) {
        if (f.path !== keep) toRemove.push(f.path)
      }
    }
    if (toRemove.length === 0) return

    setLoading(true)
    setError(null)
    try {
      const decisions: Record<string, string> = {}
      for (const g of exactGroups) {
        const keep = keepers[g.full_digest] ?? g.files[0]
        decisions[`${g.file_size}:${g.full_digest}`] = keep
      }
      await duplicatesApply({ source_dirs: [sourceDir], decisions, mode: "delete" })
      setDeletedCount(toRemove.length)
      setShowSuccess(true)
    } catch (e: unknown) {
      setError(userFriendlyError(e).message || String(e))
    } finally {
      setLoading(false)
    }
  }

  const startOver = () => {
    setShowSuccess(false)
    resetScanState()
  }

  const acceptedCount = accepted.size
  const removeCount = displayGroups
    .filter(g => accepted.has(g.id))
    .reduce((sum, g) => sum + g.files.length - 1, 0)

  if (showSuccess) {
    return (
      <div className="max-w-xl mx-auto p-6 text-center space-y-6">
        <div className="w-20 h-20 rounded-full bg-green-100 flex items-center justify-center mx-auto">
          <Check className="h-10 w-10 text-green-600" />
        </div>
        <h2 className="text-xl font-bold">
          {t("Duplicates removed!", "Duplikate entfernt!")}
        </h2>
        <p className="text-muted-foreground">
          {deletedCount} {t("files deleted", "Dateien gelöscht")}
        </p>
        <div className="flex gap-2 justify-center">
          <Button variant="outline" onClick={startOver}>
            <RotateCcw className="h-4 w-4 mr-1" />
            {t("Scan again", "Erneut scannen")}
          </Button>
          <Button onClick={() => navigate("/library")}>
            {t("View Library", "Bibliothek ansehen")}
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <WizardContainer
      steps={[
        { id: "source", label: "Select source", labelDe: "Quelle wählen" },
        { id: "scan", label: "Scan settings", labelDe: "Scan-Einstellungen" },
        { id: "results", label: "Results", labelDe: "Ergebnisse" },
        { id: "execute", label: "Execute", labelDe: "Ausführen" },
      ]}
    >
      {({ step, goNext, goBack, footer }) => (
        <>
          {error && <ErrorBanner message={error} />}

          {/* Step 0: Source */}
          {step === 0 && (
            <>
              <div className="text-center mb-6">
                <Scan className="h-12 w-12 text-primary mx-auto mb-3" />
                <h2 className="text-xl font-bold">
                  {t("Find duplicates", "Duplikate finden")}
                </h2>
                <p className="text-sm text-muted-foreground mt-1">
                  {t(
                    "Free up disk space by finding and removing duplicate files.",
                    "Speicherplatz freigeben durch Finden und Entfernen doppelter Dateien.",
                  )}
                </p>
              </div>
              <SourceDetector value={sourceDir} onChange={updateSourceDir} showTarget={false} />
              <div className="mt-6">
                <Button className="w-full" size="lg" onClick={goNext} disabled={!sourceDir}>
                  {t("Next: Settings", "Weiter: Einstellungen")}{" "}
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 1: Settings */}
          {step === 1 && (
            <>
              <h2 className="text-lg font-semibold mb-4">
                {t("Scan settings", "Scan-Einstellungen")}
              </h2>
              <PreCheckPanel sourceDirs={[sourceDir]} targetRoot="" command="duplicates" />
              <div className="mt-4 space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-1">
                    {t("Scan mode", "Scan-Modus")}
                  </label>
                  <ModeSelector value={mode} onChange={setMode} />
                  <p className="text-xs text-muted-foreground mt-1">
                    {mode === "exact"
                      ? t("Fast byte-level comparison. Finds only truly identical files.", "Schneller Byte-Vergleich. Findet nur wirklich identische Dateien.")
                      : mode === "phash"
                        ? t("Perceptual hashing. Finds cropped, resized, or format-converted copies.", "Perceptual Hashing. Findet beschnittene, skalierte oder konvertierte Kopien.")
                        : t("Looser perceptual matching. Finds similar-looking images (slower).", "Lockeres Perceptual Matching. Findet ähnlich aussehende Bilder (langsamer).")}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs text-muted-foreground">
                      {t("Min size (KB)", "Min Größe (KB)")}
                    </label>
                    <Input
                      value={minSize}
                      onChange={(e) => setMinSize(e.target.value)}
                      type="number"
                      className="text-xs"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground">
                      {t("Max size (KB)", "Max Größe (KB)")}
                    </label>
                    <Input
                      value={maxSize}
                      onChange={(e) => setMaxSize(e.target.value)}
                      type="number"
                      className="text-xs"
                      placeholder={t("Unlimited", "Unbegrenzt")}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useFastMode}
                    onChange={(e) => setUseFastMode(e.target.checked)}
                  />
                  {t("Fast mode (date pre-filter)", "Schnellmodus (Datums-Vorfilter)")}
                </label>
              </div>
              <div className="flex gap-2 mt-6">
                <Button variant="outline" onClick={goBack}>
                  {t("Back", "Zurück")}
                </Button>
                <Button
                  className="flex-1"
                  onClick={() => {
                    if (!validateScanConfig()) return
                    void runScan()
                    goNext()
                  }}
                  disabled={scanning}
                >
                  {scanning ? (
                    t("Scanning...", "Scanne...")
                  ) : (
                    <>
                      <Scan className="h-4 w-4 mr-1" />
                      {t("Scan now", "Jetzt scannen")}
                    </>
                  )}
                </Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 2: Results */}
          {step === 2 && (
            <>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">
                  {t("Duplicate groups", "Duplikatgruppen")}
                </h2>
                <div className="flex gap-2">
                  {displayGroups.length > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        if (mode !== "exact") {
                          setError(t(
                            "Apply is not yet supported for Near-duplicate / Scene-similar mode. Please use Exact mode to delete duplicates, or manually delete files.",
                            "Anwenden wird für Ähnlichkeitsmodus noch nicht unterstützt. Bitte verwende den Exakt-Modus oder lösche Dateien manuell.",
                          ))
                          return
                        }
                        acceptAll()
                      }}
                    >
                      {t("Apply all recommendations", "Alle Empfehlungen übernehmen")}
                    </Button>
                  )}
                  <Button size="sm" onClick={goNext} disabled={acceptedCount === 0}>
                    {t("Next: Execute", "Weiter: Ausführen")}{" "}
                    <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </div>
              </div>

              {scanning && (
                <ExecutionProgress
                  phase={phase}
                  totalPhases={4}
                  progress={progress}
                  log={log}
                  fileCount={liveGroups.length}
                  etaSeconds={0}
                  onMiniMode={() => {}}
                  toolName="duplicates"
                />
              )}

              {liveGroups.length > 0 && (
                <Card className="border-green-200 bg-green-50/30 mb-4">
                  <CardHeader className="pb-1">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Zap className="h-4 w-4 text-green-500" />
                      {t("Live results", "Live-Ergebnisse")} ({liveGroups.length})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="max-h-32 overflow-y-auto">
                    <p className="text-xs text-muted-foreground">
                      {t("Groups found so far…", "Bisher gefundene Gruppen…")}
                    </p>
                  </CardContent>
                </Card>
              )}

              <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                {displayGroups.length > 0 && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                    <span>
                      {displayGroups.length} {t("groups", "Gruppen")} · {acceptedCount} {t("accepted", "akzeptiert")}
                    </span>
                    <span>
                      {removeCount} {t("files will be deleted", "Dateien werden gelöscht")}
                    </span>
                  </div>
                )}

                {displayGroups.map((g) => (
                  <div key={g.id} className={`transition-opacity ${accepted.has(g.id) ? "opacity-60" : ""}`}>
                    <DuplicateGroupCard
                      group={g}
                      keeperPath={keepers[g.id] ?? g.files[0]?.path ?? ""}
                      onKeep={(path) => setGroupKeeper(g.id, path)}
                    />
                    {accepted.has(g.id) && (
                      <p className="text-[10px] text-primary mt-1 px-1">
                        {t("✓ Accepted — will delete non-keepers on execute", "✓ Akzeptiert — Nicht-Behalter werden beim Ausführen gelöscht")}
                      </p>
                    )}
                  </div>
                ))}

                {/* Empty state */}
                {hasScan && displayGroups.length === 0 && !scanning && (
                  <div className="text-center py-12 space-y-2">
                    <Check className="h-10 w-10 text-green-500 mx-auto" />
                    <p className="font-medium">
                      {t("No duplicates found", "Keine Duplikate gefunden")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t("Your library is clean!", "Deine Bibliothek ist sauber!")}
                    </p>
                  </div>
                )}
              </div>
              {footer}
            </>
          )}

          {/* Step 3: Execute */}
          {step === 3 && (
            <>
              <h2 className="text-lg font-semibold mb-4">
                {t("Execute", "Ausführen")}
              </h2>
              <div className="grid grid-cols-3 gap-2 mb-4">
                <Card className="text-center p-3">
                  <p className="text-xl font-bold text-green-600">{acceptedCount}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {t("Groups", "Gruppen")}
                  </p>
                </Card>
                <Card className="text-center p-3">
                  <p className="text-xl font-bold">{displayGroups.length - acceptedCount}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {t("Skipped", "Übersprungen")}
                  </p>
                </Card>
                <Card className="text-center p-3">
                  <p className="text-xl font-bold text-red-600">{removeCount}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {t("Delete", "Löschen")}
                  </p>
                </Card>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={goBack}>
                  {t("Back", "Zurück")}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={handleApply}
                  disabled={removeCount === 0 || loading}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {t(`Delete ${removeCount} files`, `${removeCount} Dateien löschen`)}
                </Button>
              </div>
              {footer}
            </>
          )}
        </>
      )}
    </WizardContainer>
  )
}
