// desktop/src/pages/DuplicatesPage.tsx
// Visual refresh — pill mode selector, styled group cards, all logic preserved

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
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Check, RotateCcw, Scan, Trash2, ChevronRight, Star, ImageIcon } from "lucide-react"
import { ErrorBanner } from "@/components/shared/ErrorBanner"
import type { ExactDuplicateGroup } from "@/types"

// ── Types ────────────────────────────────────────────────────────────────────

type DupMode = "exact" | "phash" | "cnn"

interface DisplayGroup {
  id: string
  files: Array<{ path: string; size: number; width?: number; height?: number }>
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const DUP_PHASES = [
  { nameEn: "Scanning files...",        nameDe: "Dateien werden gescannt...",      endAt: 15, increment: 1.5 },
  { nameEn: "Sample fingerprinting...", nameDe: "Sample-Fingerprinting...",         endAt: 50, increment: 1   },
  { nameEn: "Full hashing...",          nameDe: "Vollständiges Hashing...",         endAt: 85, increment: 0.5 },
  { nameEn: "Byte comparison...",       nameDe: "Byte-Vergleich...",                endAt: 98, increment: 0.3 },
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

// ── Mode selector (pill style) ────────────────────────────────────────────────

const ModeSelector = ({ value, onChange }: { value: DupMode; onChange: (m: DupMode) => void }) => {
  const t = useT()
  const modes: { key: DupMode; en: string; de: string; desc_en: string; desc_de: string }[] = [
    { key: "exact", en: "Exact (byte-level)", de: "Exakt (Byte-Ebene)", desc_en: "Identical bytes · fast", desc_de: "Identische Bytes · schnell" },
    { key: "phash", en: "Near-duplicate (pHash)", de: "Fast gleich (pHash)", desc_en: "Cropped, resized, converted", desc_de: "Beschnitten, skaliert, konvertiert" },
    { key: "cnn",   en: "Scene-similar (AI)", de: "Ähnliche Szene (KI)", desc_en: "Same moment, different shot", desc_de: "Gleicher Moment, anderes Foto" },
  ]
  return (
    <div className="flex gap-1 bg-card border border-border rounded-lg p-1">
      {modes.map(m => (
        <button
          key={m.key}
          type="button"
          onClick={() => onChange(m.key)}
          title={t(m.desc_en, m.desc_de)}
          className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            value === m.key
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t(m.en, m.de)}
        </button>
      ))}
    </div>
  )
}

// ── Duplicate group card ───────────────────────────────────────────────────────

const DuplicateGroupCard = ({
  group,
  keeperPath,
  onKeep,
  isAccepted,
  mode,
}: {
  group: DisplayGroup
  keeperPath: string
  onKeep: (path: string) => void
  isAccepted?: boolean
  mode: DupMode
}) => {
  const t = useT()
  const auto = bestFile(group.files)

  return (
    <div className={`rounded-xl border bg-card overflow-hidden transition-opacity ${isAccepted ? "opacity-60" : "border-border"}`}>
      {/* Group header */}
      <div className="px-4 py-2.5 border-b border-border flex items-center gap-3">
        <span className="text-xs text-muted-foreground">
          {group.files.length} {t("files", "Dateien")} · {formatSize(group.files[0]?.size ?? 0)} {t("each", "je")} · {mode === "exact" ? t("Exact match", "Exakte Übereinstimmung") : mode === "phash" ? t("Perceptual match", "Perzeptuelle Übereinstimmung") : t("Similar match", "Ähnlichkeits-Match")}
        </span>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Check className="h-3 w-3 text-primary shrink-0" />
          <span>{t("Recommended:", "Empfohlen:")} <span className="font-medium text-foreground">{basename(auto)}</span></span>
        </div>
        <div className="ml-auto flex gap-2 shrink-0">
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => onKeep(auto)}>
            <Star className="h-3 w-3 text-status-warning" />
            {t("Keep best", "Bestes behalten")}
          </Button>
        </div>
      </div>

      {/* Side-by-side files */}
      <div className="flex gap-3 p-4 overflow-x-auto">
        {group.files.map((file) => {
          const isKeeper = file.path === keeperPath
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => onKeep(file.path)}
              className={`flex-shrink-0 rounded-lg overflow-hidden text-left transition-all ${
                isKeeper
                  ? "border-2 border-primary bg-primary/5"
                  : "border-2 border-border hover:border-primary/40"
              }`}
            >
              {/* Thumbnail */}
              <div className={`w-36 h-36 flex items-center justify-center relative ${isKeeper ? "bg-primary/8" : "bg-muted"}`}>
                <ImageIcon className={`h-8 w-8 ${isKeeper ? "text-primary/30" : "text-muted-foreground/20"}`} />
                {isKeeper && (
                  <div className="absolute top-2 left-2 bg-primary text-primary-foreground text-[9px] font-bold px-1.5 py-0.5 rounded">
                    ★ KEEP
                  </div>
                )}
                {!isKeeper && (
                  <div className="absolute top-2 left-2 bg-destructive text-destructive-foreground text-[9px] font-bold px-1.5 py-0.5 rounded">
                    DELETE
                  </div>
                )}
              </div>
              {/* Meta */}
              <div className="px-2 py-1.5 max-w-[144px] space-y-0.5">
                <p className={`text-xs font-medium truncate ${isKeeper ? "text-foreground" : "text-muted-foreground"}`}>{basename(file.path)}</p>
                <p className="text-[10px] text-muted-foreground">
                  {formatSize(file.size)}{file.width ? ` · ${file.width}×${file.height}` : ""}
                </p>
                <p className="text-[10px] font-mono text-muted-foreground/60 truncate">{file.path.split(/[/\\]/).slice(0, -1).join("/")}/</p>
                {isKeeper && <p className="text-[10px] text-primary font-semibold">{t("★ keep", "★ behalten")}</p>}
              </div>
            </button>
          )
        })}
      </div>

      {/* Footer */}
      {isAccepted && (
        <div className="px-4 py-2 border-t border-border bg-primary/5 flex items-center gap-2">
          <Check className="h-3 w-3 text-primary shrink-0" />
          <span className="text-xs text-primary">{t("Accepted — queued for deletion on Apply", "Akzeptiert — zur Löschung vorgemerkt")}</span>
        </div>
      )}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DuplicatesPage() {
  const t = useT()
  const navigate = useNavigate()
  const { phase, progress, log, start: startSim, complete: completeSim } = useSimulatedProgress(DUP_PHASES)

  const [sourceDir, setSourceDir] = useState("")
  const [mode, setMode] = useState<DupMode>("exact")
  const [minSize, setMinSize] = useState("")
  const [maxSize, setMaxSize] = useState("")
  const [useFastMode, setUseFastMode] = useState(true)

  const [displayGroups, setDisplayGroups] = useState<DisplayGroup[]>([])
  const [keepers, setKeepers] = useState<Record<string, string>>({})
  const [accepted, setAccepted] = useState<Set<string>>(new Set())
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
    setDisplayGroups([]); setKeepers({}); setAccepted(new Set()); setExactGroups([]); setLiveGroups([]); setDeletedCount(0); setShowSuccess(false); setHasScan(false)
  }

  useEffect(() => { resetScanState(); setError(null) }, [mode, minSize, maxSize, useFastMode])

  useEffect(() => {
    if (!isTauriAppAvailable()) return
    let unlisten: (() => void) | undefined
    const setup = async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event")
        unlisten = await listen<unknown>("early-duplicate", (e) => setLiveGroups(prev => [...prev, e.payload]))
      } catch { unlisten = undefined }
    }
    void setup()
    return () => { unlisten?.() }
  }, [])

  const updateSourceDir = (path: string) => { setSourceDir(path); resetScanState(); setError(null) }

  const validateScanConfig = (): boolean => {
    if (!sourceDir.trim()) { setError(t("Select a source directory before scanning.", "Wähle vor dem Scan ein Quellverzeichnis.")); return false }
    if (minSizeBytes !== undefined && maxSizeBytes !== undefined && minSizeBytes > maxSizeBytes) { setError(t("Minimum size cannot be larger than maximum size.", "Minimale Größe darf nicht größer als maximale Größe sein.")); return false }
    return true
  }

  const runScan = async () => {
    if (!validateScanConfig()) return
    setScanning(true); setError(null); resetScanState(); startSim()
    try {
      const baseConfig = { source_dirs: [sourceDir], include_patterns: [] as string[], exclude_patterns: [] as string[], min_size_bytes: minSizeBytes, max_size_bytes: maxSizeBytes, use_date_prefilter: useFastMode, fast: useFastMode }
      if (mode === "exact") {
        const r = await duplicateScan(baseConfig)
        const groups = r.exact_groups ?? []
        setExactGroups(groups)
        const disp: DisplayGroup[] = groups.map((g, i) => ({ id: g.full_digest || String(i), files: g.files.map((p: string) => ({ path: p, size: g.file_size })) }))
        setDisplayGroups(disp)
        const k: Record<string, string> = {}; for (const dg of disp) k[dg.id] = bestFile(dg.files)
        setKeepers(k); setHasScan(true); completeSim()
        toast("success", t(`Found ${groups.length} duplicate groups`, `${groups.length} Duplikatgruppen gefunden`))
      } else {
        const r = await similarImagesScan({ ...baseConfig, hash_size: 8, max_distance: mode === "cnn" ? 10 : 6, max_images: 500, max_pairs: 150_000 })
        const groups = r.similar_groups ?? []
        const disp: DisplayGroup[] = groups.map((g, i) => {
          const anchor = { path: g.anchor_path, size: 0, width: undefined as number | undefined, height: undefined as number | undefined }
          const members = g.members.map((m: any) => ({ path: m.path, size: 0, width: m.width || undefined, height: m.height || undefined }))
          return { id: `${g.anchor_path}-${i}`, files: [anchor, ...members] }
        })
        setDisplayGroups(disp)
        const k: Record<string, string> = {}; for (const dg of disp) k[dg.id] = dg.files[0].path
        setKeepers(k); setHasScan(true); completeSim()
        toast(r.guardrail?.blocked ? "info" : "success", r.guardrail?.blocked ? t("Scan was limited by a safety guardrail.", "Scan wurde durch eine Sicherheitsgrenze begrenzt.") : t(`Found ${groups.length} duplicate groups`, `${groups.length} Duplikatgruppen gefunden`))
      }
    } catch (e: unknown) { setError(userFriendlyError(e).message || String(e)); completeSim() }
    finally { setScanning(false) }
  }

  const setGroupKeeper = (groupId: string, path: string) => {
    setKeepers(k => ({ ...k, [groupId]: path }))
    setAccepted(a => new Set([...a, groupId]))
  }

  const acceptAll = () => { setAccepted(new Set(displayGroups.map(g => g.id))) }

  const handleApply = async () => {
    if (mode !== "exact") { setError(t("Apply is not yet supported for Near-duplicate / Scene-similar mode.", "Anwenden wird für Ähnlichkeitsmodus noch nicht unterstützt.")); return }
    const toRemove: string[] = []
    for (const g of displayGroups) {
      if (!accepted.has(g.id)) continue
      const keep = keepers[g.id]
      for (const f of g.files) if (f.path !== keep) toRemove.push(f.path)
    }
    if (toRemove.length === 0) return
    setLoading(true); setError(null)
    try {
      const decisions: Record<string, string> = {}
      for (const g of exactGroups) { const keep = keepers[g.full_digest] ?? g.files[0]; decisions[`${g.file_size}:${g.full_digest}`] = keep }
      await duplicatesApply({ source_dirs: [sourceDir], decisions, mode: "delete" })
      setDeletedCount(toRemove.length); setShowSuccess(true)
    } catch (e: unknown) { setError(userFriendlyError(e).message || String(e)) }
    finally { setLoading(false) }
  }

  const acceptedCount = accepted.size
  const removeCount = displayGroups.filter(g => accepted.has(g.id)).reduce((sum, g) => sum + g.files.length - 1, 0)

  if (showSuccess) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center space-y-5 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-status-success/12 flex items-center justify-center mx-auto">
            <Check className="h-8 w-8 text-status-success" />
          </div>
          <h2 className="text-xl font-bold">{t("Duplicates removed!", "Duplikate entfernt!")}</h2>
          <p className="text-muted-foreground text-sm">{deletedCount} {t("files deleted", "Dateien gelöscht")}</p>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={() => { setShowSuccess(false); resetScanState() }}>
              <RotateCcw className="h-4 w-4 mr-1" />{t("Scan again", "Erneut scannen")}
            </Button>
            <Button onClick={() => navigate("/library")}>
              {t("View Library", "Bibliothek ansehen")}<ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <WizardContainer steps={[
      { id: "source",  label: "Select source",  labelDe: "Quelle wählen"       },
      { id: "scan",    label: "Scan settings",  labelDe: "Scan-Einstellungen"   },
      { id: "results", label: "Results",         labelDe: "Ergebnisse"           },
      { id: "execute", label: "Execute",         labelDe: "Ausführen"            },
    ]}>
      {({ step, goNext, goBack, footer }) => (
        <>
          {error && <ErrorBanner message={error} />}

          {/* Step 0 — Source */}
          {step === 0 && (
            <>
              <div className="text-center mb-6">
                <Scan className="h-10 w-10 text-primary mx-auto mb-3" />
                <h2 className="text-xl font-bold">{t("Find duplicates", "Duplikate finden")}</h2>
                <p className="text-sm text-muted-foreground mt-1">{t("Free up disk space by finding and removing duplicate files.", "Speicherplatz durch Entfernen doppelter Dateien freigeben.")}</p>
              </div>
              <SourceDetector value={sourceDir} onChange={updateSourceDir} showTarget={false} />
              <div className="mt-6">
                <Button className="w-full" size="lg" onClick={goNext} disabled={!sourceDir}>{t("Next: Settings", "Weiter: Einstellungen")} <ChevronRight className="h-4 w-4 ml-1" /></Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 1 — Settings */}
          {step === 1 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Scan settings", "Scan-Einstellungen")}</h2>
              <PreCheckPanel sourceDirs={[sourceDir]} targetRoot="" command="duplicates" />
              <div className="mt-4 space-y-4">
                <div>
                  <label className="text-sm font-medium block mb-2">{t("Scan mode", "Scan-Modus")}</label>
                  <ModeSelector value={mode} onChange={setMode} />
                  <p className="text-xs text-muted-foreground mt-1.5">
                    {mode === "exact" ? t("Fast byte-level comparison. Finds only truly identical files.", "Schneller Byte-Vergleich. Findet nur wirklich identische Dateien.")
                      : mode === "phash" ? t("Perceptual hashing. Finds cropped, resized, or converted copies.", "Perceptual Hashing. Findet beschnittene oder skalierte Kopien.")
                      : t("Looser perceptual matching. Finds similar-looking images (slower).", "Lockeres Matching. Findet ähnlich aussehende Bilder (langsamer).")}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">{t("Min size (KB)", "Min Größe (KB)")}</label>
                    <Input value={minSize} onChange={e => setMinSize(e.target.value)} type="number" className="text-xs" placeholder="0" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">{t("Max size (KB)", "Max Größe (KB)")}</label>
                    <Input value={maxSize} onChange={e => setMaxSize(e.target.value)} type="number" className="text-xs" placeholder={t("Unlimited", "Unbegrenzt")} />
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={useFastMode} onChange={e => setUseFastMode(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
                  {t("Fast mode (date pre-filter)", "Schnellmodus (Datums-Vorfilter)")}
                </label>
              </div>
              <div className="flex gap-2 mt-6">
                <Button variant="outline" onClick={goBack}>{t("Back", "Zurück")}</Button>
                <Button className="flex-1" onClick={() => { if (!validateScanConfig()) return; void runScan(); goNext() }} disabled={scanning}>
                  <Scan className="h-4 w-4 mr-1" />
                  {scanning ? t("Scanning...", "Scanne...") : t("Scan now", "Jetzt scannen")}
                </Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 2 — Results */}
          {step === 2 && (
            <>
              <div className="flex items-center justify-between mb-4 gap-3">
                <h2 className="text-lg font-semibold">{t("Duplicate groups", "Duplikatgruppen")}</h2>
                <div className="flex gap-2 shrink-0">
                  {displayGroups.length > 0 && (
                    <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => {
                      if (mode !== "exact") { setError(t("Apply is not yet supported for this mode.", "Anwenden wird für diesen Modus noch nicht unterstützt.")); return }
                      acceptAll()
                    }}>{t("Apply all", "Alle übernehmen")}</Button>
                  )}
                  <Button size="sm" className="h-8 text-xs" onClick={goNext} disabled={acceptedCount === 0}>
                    {t("Next: Execute", "Weiter: Ausführen")} <ChevronRight className="h-3 w-3 ml-1" />
                  </Button>
                </div>
              </div>

              {scanning && (
                <ExecutionProgress phase={phase} totalPhases={4} progress={progress} log={log} fileCount={liveGroups.length} etaSeconds={0} onMiniMode={() => {}} toolName="duplicates" />
              )}

              {displayGroups.length > 0 && (
                <p className="text-xs text-muted-foreground mb-3">
                  {displayGroups.length} {t("groups", "Gruppen")} · <span className="text-primary">{acceptedCount} {t("accepted", "akzeptiert")}</span> · {removeCount} {t("files queued for deletion", "Dateien zur Löschung vorgemerkt")}
                </p>
              )}

              <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                {displayGroups.map(g => (
                  <DuplicateGroupCard key={g.id} group={g} keeperPath={keepers[g.id] ?? g.files[0]?.path ?? ""} onKeep={path => setGroupKeeper(g.id, path)} isAccepted={accepted.has(g.id)} mode={mode} />
                ))}
                {hasScan && displayGroups.length === 0 && !scanning && (
                  <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
                    <div className="w-12 h-12 rounded-full bg-status-success/10 flex items-center justify-center">
                      <Check className="h-6 w-6 text-status-success" />
                    </div>
                    <p className="font-medium">{t("No duplicates found", "Keine Duplikate gefunden")}</p>
                    <p className="text-sm text-muted-foreground">{t("Your library is clean!", "Deine Bibliothek ist sauber!")}</p>
                  </div>
                )}
              </div>
              {footer}
            </>
          )}

          {/* Step 3 — Execute */}
          {step === 3 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Execute", "Ausführen")}</h2>
              <div className="grid grid-cols-3 gap-3 mb-5">
                <div className="rounded-xl border border-border bg-card p-4 text-center">
                  <p className="text-2xl font-bold text-status-success">{acceptedCount}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t("Groups accepted", "Gruppen akzeptiert")}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4 text-center">
                  <p className="text-2xl font-bold text-muted-foreground">{displayGroups.length - acceptedCount}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t("Skipped", "Übersprungen")}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-4 text-center">
                  <p className="text-2xl font-bold text-destructive">{removeCount}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t("Files to delete", "Dateien löschen")}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={goBack}>{t("Back", "Zurück")}</Button>
                <Button variant="destructive" className="flex-1" onClick={handleApply} disabled={removeCount === 0 || loading}>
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
