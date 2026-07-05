// desktop/src/pages/OrganizePage.tsx
// Visual refresh — styled preset cards, stat card numbers, token chips, all logic preserved

import { useEffect, useMemo, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { useProgress } from "@/lib/progress-context"
import { useSimulatedProgress } from "@/lib/use-simulated-progress"
import { isTauriAppAvailable, organizePreview, organizeApply } from "@/lib/tauri-bridge"
import { userFriendlyError } from "@/lib/error-utils"
import { WizardContainer } from "@/components/shared/WizardContainer"
import { SourceDetector } from "@/components/shared/SourceDetector"
import { PreCheckPanel } from "@/components/shared/PreCheckPanel"
import { ExecutionProgress } from "@/components/shared/ExecutionProgress"
import { PageHeader } from "@/components/layout/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { Zap, Check, RotateCcw, FolderSync, Heart, Coffee, ChevronRight } from "lucide-react"
import type { OrganizePlannerOptions, OrganizePreviewResponse, OrganizeExecutionResult } from "@/types"
import type { DateSource } from "@/types/organizer"
import { PAYPAL_DONATE_URL } from "@/lib/external-links"
import { getDefaultSourceDir } from "@/lib/source-dir"

// ── Constants ─────────────────────────────────────────────────────────────────

const PRESETS = [
  { id: "ymd",    label: "Year / Month / Day",  labelDe: "Jahr / Monat / Tag",  pattern: "{year}/{month_name}/{day}",     example: "2026/May/26/IMG.jpg",      desc: "Best for most users",  descDe: "Beste Wahl"        },
  { id: "ym",     label: "Year / Month",         labelDe: "Jahr / Monat",         pattern: "{year}/{year_month}",          example: "2026/2026-05/IMG.jpg",      desc: "Simpler",              descDe: "Einfacher"         },
  { id: "flat",   label: "Year-Month-Day",        labelDe: "Jahr-Monat-Tag",       pattern: "{year}-{month}-{day}",         example: "2026-05-26/IMG.jpg",        desc: "Flat folders",         descDe: "Flache Ordner"     },
  { id: "camera", label: "Camera / Date",         labelDe: "Kamera / Datum",       pattern: "{camera}/{year}/{month_name}", example: "iPhone/2026/May/IMG.jpg",   desc: "By camera",            descDe: "Nach Kamera"       },
]

const TOKENS = [
  { token: "{year}",           label: "2026"       },
  { token: "{month}",          label: "05"         },
  { token: "{month_name}",     label: "May"        },
  { token: "{month_name_de}",  label: "Mai"        },
  { token: "{day}",            label: "26"         },
  { token: "{year_month}",     label: "2026-05"    },
  { token: "{year_month_day}", label: "2026-05-26" },
  { token: "{camera}",         label: "iPhone"     },
]

const ORG_PHASES = [
  { nameEn: "Scanning files...",  nameDe: "Dateien werden gescannt...", endAt: 15, increment: 0.5 },
  { nameEn: "Reading dates...",   nameDe: "Daten werden gelesen...",    endAt: 50, increment: 0.3 },
  { nameEn: "Building plan...",   nameDe: "Plan wird erstellt...",      endAt: 98, increment: 0.2 },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

type OrganizeSelectionState = { organizeSelection?: { sourceRoot: string; selectedPaths: string[] } }

function normalizePath(value: string): string { return value.trim().replace(/[\\/]+$/, "") }

function toRelativePattern(sourceRoot: string, filePath: string): string | null {
  const normalizedRoot = normalizePath(sourceRoot)
  const normalizedFile = filePath.replace(/\\/g, "/")
  const rootWithSlash = `${normalizedRoot.replace(/\\/g, "/")}/`
  if (!normalizedFile.toLowerCase().startsWith(rootWithSlash.toLowerCase())) return null
  return normalizedFile.slice(rootWithSlash.length)
}

function buildSelectionPatterns(sourceRoot: string, selectedPaths: string[]): string[] {
  const uniquePatterns = new Set<string>()
  for (const path of selectedPaths) { const rel = toRelativePattern(sourceRoot, path); if (rel) uniquePatterns.add(rel) }
  return Array.from(uniquePatterns).sort()
}

function buildOptionsSignature(options: OrganizePlannerOptions): string {
  return JSON.stringify({ source_dirs: options.source_dirs, target_root: options.target_root, pattern: options.pattern, operation_mode: options.operation_mode, cleanup_empty_dirs: options.cleanup_empty_dirs ?? false, date_source: options.date_source ?? "auto", include_patterns: options.include_patterns, exclude_patterns: options.exclude_patterns })
}

function buildOptions(sourceDir: string, targetDir: string, pattern: string, operationMode: "copy" | "move" | "link", cleanupEmpty: boolean, dateSource: string, includePatterns: string[] = []): OrganizePlannerOptions {
  return { source_dirs: [sourceDir], target_root: targetDir, pattern, recursive: true, include_hidden: false, follow_symlinks: false, operation_mode: operationMode, exiftool_path: null, include_associated_files: true, conflict_policy: "rename", cleanup_empty_dirs: cleanupEmpty, include_patterns: includePatterns, exclude_patterns: [], batch_size: 500, date_source: dateSource as DateSource }
}

function getCount(value: number | undefined | null): number { return Number.isFinite(value) ? Number(value) : 0 }

function formatExecutionSummary(result: OrganizeExecutionResult): string {
  const copied = getCount(result.copied_count), moved = getCount(result.moved_count), linked = getCount(result.linked_count)
  const executed = getCount(result.executed_count) || copied + moved + linked
  if (linked > 0 && copied === 0 && moved === 0) return `${linked} files linked`
  return `${executed} files processed`
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function OrganizePage() {
  const t = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const { startProgress: startGlobal, updateProgress: updateGlobal, finishProgress: finishGlobal } = useProgress()
  const { phase, progress, log, start: startSim, complete: completeSim } = useSimulatedProgress(ORG_PHASES)
  const organizeSelection = (location.state as OrganizeSelectionState | null)?.organizeSelection

  const [preview, setPreview]                   = useState<OrganizePreviewResponse | null>(null)
  const [previewSignature, setPreviewSignature] = useState<string | null>(null)
  const [result, setResult]                     = useState<OrganizeExecutionResult | null>(null)
  const [loading, setLoading]                   = useState(false)
  const [error, setError]                       = useState<string | null>(null)
  const [executing, setExecuting]               = useState(false)
  const [showSuccess, setShowSuccess]           = useState(false)

  const [sourceDir, setSourceDir]       = useState("")
  const [targetDir, setTargetDir]       = useState(() => getDefaultSourceDir())
  const [pattern, setPattern]           = useState("{year}/{month_name}/{day}")
  const [customPattern, setCustomPattern] = useState(false)
  const [operationMode, setOperationMode] = useState<"copy" | "move" | "link">("link")
  const [cleanupEmpty, setCleanupEmpty]   = useState(true)
  const [dateSource, setDateSource]       = useState("auto")
  const [selectionDismissed, setSelectionDismissed] = useState(false)

  const selectedPatterns = useMemo(
    () => organizeSelection ? buildSelectionPatterns(organizeSelection.sourceRoot, organizeSelection.selectedPaths) : [],
    [organizeSelection],
  )
  const hasActiveSelectionFilter = Boolean(organizeSelection && !selectionDismissed && selectedPatterns.length > 0)

  const currentOptions = useMemo(
    () => buildOptions(sourceDir, targetDir, pattern, operationMode, cleanupEmpty, dateSource, hasActiveSelectionFilter ? selectedPatterns : []),
    [cleanupEmpty, dateSource, hasActiveSelectionFilter, operationMode, pattern, selectedPatterns, sourceDir, targetDir],
  )
  const currentOptionsSignature = useMemo(() => buildOptionsSignature(currentOptions), [currentOptions])
  const previewIsCurrent = previewSignature === currentOptionsSignature

  useEffect(() => { if (!organizeSelection) return; setSelectionDismissed(false); setSourceDir(organizeSelection.sourceRoot) }, [organizeSelection])
  useEffect(() => { setPreview(null); setPreviewSignature(null); setResult(null); setShowSuccess(false) }, [currentOptionsSignature])

  const runPreview = async (): Promise<boolean> => {
    if (!isTauriAppAvailable()) { setError(t("Desktop bridge unavailable in browser preview.", "Desktop-Bridge in der Browser-Vorschau nicht verfügbar.")); return false }
    setLoading(true); setError(null); startSim()
    try { const r = await organizePreview(currentOptions); completeSim(); setPreview(r); setPreviewSignature(currentOptionsSignature); return true }
    catch (e) { setError(userFriendlyError(e).message || String(e)); return false }
    finally { setLoading(false) }
  }

  const runApply = async (requirePreview = false) => {
    if (!isTauriAppAvailable()) { setError(t("Desktop bridge unavailable in browser preview.", "Desktop-Bridge in der Browser-Vorschau nicht verfügbar.")); return }
    if (requirePreview && (!preview || !previewIsCurrent)) { setError(t("Run a current preview before executing.", "Führe vor der Ausführung eine aktuelle Vorschau aus.")); return }
    if (preview && previewIsCurrent && preview.planned_count === 0) { setError(t("The current preview has no files to execute.", "Die aktuelle Vorschau enthält keine ausführbaren Dateien.")); return }
    setExecuting(true); setError(null)
    startSim()
    startGlobal(t("Organizing...", "Organisiere..."), preview && previewIsCurrent ? preview.planned_count : 100)
    try { const r = await organizeApply(currentOptions); completeSim(); updateGlobal(100); setResult(r); setShowSuccess(true) }
    catch (e) { setError(userFriendlyError(e).message || String(e)) }
    finally { setTimeout(() => finishGlobal(), 500); setExecuting(false) }
  }

  const startOver = () => { setShowSuccess(false); setPreview(null); setResult(null); setPreviewSignature(null); setError(null) }

  if (showSuccess && result) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center space-y-5 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-status-success/12 flex items-center justify-center mx-auto">
            <Check className="h-8 w-8 text-status-success" />
          </div>
          <h2 className="text-xl font-bold">{t("Organization complete!", "Organisation abgeschlossen!")}</h2>
          <p className="text-muted-foreground text-sm">{formatExecutionSummary(result)}</p>
          <div className="rounded-xl border border-status-warning/20 bg-status-warning/8 p-4 space-y-3">
            <Heart className="h-5 w-5 text-status-error mx-auto" fill="currentColor" />
            <p className="text-sm">{t("Enjoying Media Manager?", "Gefällt dir Media Manager?")}</p>
            <div className="flex gap-2 justify-center">
              <a href={PAYPAL_DONATE_URL} target="_blank" rel="noopener noreferrer"><Button size="sm" className="gap-1.5"><Coffee className="h-3 w-3" />{t("Donate", "Spenden")}</Button></a>
              <a href="https://github.com/mries/media-manager" target="_blank"><Button variant="outline" size="sm">⭐ Star</Button></a>
            </div>
          </div>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={startOver}><RotateCcw className="h-4 w-4 mr-1" />{t("Organize more", "Weitere organisieren")}</Button>
            <Button onClick={() => navigate("/library")}>{t("View Library", "Bibliothek ansehen")}<ChevronRight className="h-4 w-4 ml-1" /></Button>
          </div>
        </div>
      </div>
    )
  }

  if (executing) {
    return (
      <div className="max-w-xl mx-auto p-6">
        <PageHeader title={t("Organizing files...", "Dateien werden organisiert...")} />
        <ExecutionProgress phase={phase} totalPhases={3} progress={progress} log={log} fileCount={preview?.planned_count || 0} etaSeconds={0} onMiniMode={() => {}} toolName="organize" />
      </div>
    )
  }

  return (
    <WizardContainer steps={[
      { id: "source",  label: "Select source",    labelDe: "Quelle wählen"       },
      { id: "pattern", label: "Folder structure",  labelDe: "Ordnerstruktur"       },
      { id: "options", label: "Options",            labelDe: "Optionen"             },
      { id: "execute", label: "Execute",            labelDe: "Ausführen"            },
    ]}>
      {({ step, goNext, footer }) => (
        <>
          {/* Step 0 — Source */}
          {step === 0 && (
            <>
              <div className="text-center mb-6">
                <FolderSync className="h-10 w-10 text-primary mx-auto mb-3" />
                <h2 className="text-xl font-bold">{t("Organize your media", "Medien organisieren")}</h2>
                <p className="text-sm text-muted-foreground mt-1">{t("Automatically sort photos into dated folders by EXIF date.", "Fotos automatisch in datierte Ordner nach EXIF-Datum sortieren.")}</p>
              </div>

              {organizeSelection && (
                <div className="mb-4 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">
                        {hasActiveSelectionFilter ? t("Organize selected files from Library", "Ausgewählte Dateien aus der Bibliothek organisieren") : t("Selection filter unavailable", "Auswahlfilter nicht verfügbar")}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {hasActiveSelectionFilter ? t(`Only ${selectedPatterns.length} selected files will be included.`, `Nur ${selectedPatterns.length} ausgewählte Dateien werden einbezogen.`) : t("Falling back to full source scan.", "Greife auf vollständigen Quell-Scan zurück.")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="secondary">{organizeSelection.selectedPaths.length}</Badge>
                      {hasActiveSelectionFilter && <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setSelectionDismissed(true)}>{t("Use full source", "Ganze Quelle")}</Button>}
                    </div>
                  </div>
                </div>
              )}

              <SourceDetector value={sourceDir} onChange={setSourceDir} targetValue={targetDir} onTargetChange={setTargetDir} autoFillSource={false} rememberSource={false} />
              <div className="mt-6">
                <Button className="w-full" size="lg" onClick={goNext} disabled={!sourceDir || !targetDir}>
                  {t("Next: Pattern", "Weiter: Muster")} <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 1 — Pattern */}
          {step === 1 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Choose folder structure", "Ordnerstruktur wählen")}</h2>

              {/* Preset cards */}
              <div className="grid grid-cols-2 gap-2.5">
                {PRESETS.map(p => (
                  <button
                    key={p.id}
                    onClick={() => { setPattern(p.pattern); setCustomPattern(false) }}
                    className={`text-left p-3 rounded-xl border transition-all flex flex-col gap-1.5 ${
                      pattern === p.pattern && !customPattern
                        ? "border-primary bg-primary/8 ring-1 ring-primary/20"
                        : "border-border hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-medium">{t(p.label, p.labelDe)}</p>
                    <p className="text-[10px] text-muted-foreground">{t(p.desc, p.descDe)}</p>
                    <code className="text-[10px] text-primary/80 bg-muted/60 px-1.5 py-0.5 rounded font-mono">{p.example}</code>
                  </button>
                ))}
              </div>

              {/* Custom pattern */}
              <button
                onClick={() => setCustomPattern(!customPattern)}
                className={`w-full mt-2.5 text-left p-3 rounded-xl border transition-all ${customPattern ? "border-primary bg-primary/8" : "border-border hover:border-primary/30"}`}
              >
                <span className="text-sm font-medium">{t("Custom pattern", "Eigenes Muster")}</span>
                {customPattern && (
                  <div className="mt-2.5 space-y-2" onClick={e => e.stopPropagation()}>
                    <Input value={pattern} onChange={e => setPattern(e.target.value)} className="text-xs font-mono" />
                    <div className="flex flex-wrap gap-1">
                      {TOKENS.map(tk => (
                        <button key={tk.token} onClick={() => setPattern(p => p + tk.token)}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-muted hover:bg-primary/10 border border-border/60 font-mono text-muted-foreground hover:text-primary transition-colors">
                          {tk.token}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </button>

              <div className="flex justify-end mt-5">
                <Button onClick={goNext}>{t("Next: Options", "Weiter: Optionen")} <ChevronRight className="h-4 w-4 ml-1" /></Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 2 — Options */}
          {step === 2 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Options", "Optionen")}</h2>
              <PreCheckPanel sourceDirs={[sourceDir]} targetRoot={targetDir} command="organize" includePatterns={currentOptions.include_patterns} excludePatterns={currentOptions.exclude_patterns} />
              <div className="mt-4 space-y-4">
                {hasActiveSelectionFilter && (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-muted-foreground">
                    {t("This run is filtered to the selected library items.", "Dieser Lauf ist auf die ausgewählten Bibliothekseinträge gefiltert.")}
                  </div>
                )}
                {/* Operation mode */}
                <div>
                  <label className="text-sm font-medium block mb-2">{t("Operation mode", "Operationsmodus")}</label>
                  <div className="flex gap-2">
                    {(["copy", "move", "link"] as const).map(mode => (
                      <Tooltip key={mode}>
                        <TooltipTrigger asChild>
                          <label className={`flex-1 text-center p-2.5 rounded-xl border-2 cursor-pointer transition-all ${operationMode === mode ? "border-primary bg-primary/8" : "border-border hover:border-primary/30"}`}>
                            <input type="radio" className="sr-only" checked={operationMode === mode} onChange={() => setOperationMode(mode)} />
                            <span className="text-sm font-medium">{mode === "copy" ? t("Copy", "Kopieren") : mode === "move" ? t("Move", "Verschieben") : t("Hardlinks", "Hardlinks")}</span>
                          </label>
                        </TooltipTrigger>
                        <TooltipContent side="bottom">{mode === "link" ? t("Instant, no extra space", "Sofort, kein Extra-Speicher") : ""}</TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={cleanupEmpty} onChange={e => setCleanupEmpty(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
                  {t("Remove empty folders after", "Leere Ordner danach entfernen")}
                </label>
                <div>
                  <label className="text-sm font-medium block mb-1.5">{t("Date source", "Datumsquelle")}</label>
                  <select value={dateSource} onChange={e => setDateSource(e.target.value)} className="w-full text-sm rounded-lg border border-border bg-background px-3 py-2">
                    <option value="auto">{t("Auto (EXIF > file date)", "Auto (EXIF > Dateidatum)")}</option>
                    <option value="exif">{t("EXIF only", "Nur EXIF")}</option>
                    <option value="filename">{t("Filename only", "Nur Dateiname")}</option>
                    <option value="mtime">{t("File date only", "Nur Dateidatum")}</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-2 mt-5">
                <Button className="flex-1" onClick={async () => { const ok = await runPreview(); if (ok) goNext() }} disabled={loading}>
                  {loading ? t("Scanning...", "Scanne...") : t("Preview", "Vorschau")}
                </Button>
                <Button variant="secondary" className="flex-1 gap-1.5" onClick={() => runApply()} disabled={loading || executing || !sourceDir || !targetDir}>
                  <Zap className="h-4 w-4" /> {t("Execute", "Ausführen")}
                </Button>
              </div>
              {preview && !previewIsCurrent && (
                <p className="text-xs text-status-warning mt-2">{t("Options changed — run preview again before executing.", "Optionen geändert — Vorschau erneut ausführen.")}</p>
              )}
              {error && <p className="text-sm text-destructive mt-2">{error}</p>}
              {footer}
            </>
          )}

          {/* Step 3 — No preview */}
          {step === 3 && !preview && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Preview required", "Vorschau erforderlich")}</h2>
              <div className="rounded-lg border border-status-warning/30 bg-status-warning/8 px-4 py-3 text-sm text-status-warning">
                {t("The previous preview is no longer available. Go back and generate a new preview.", "Die vorherige Vorschau ist nicht mehr verfügbar. Zurück und neue Vorschau erstellen.")}
              </div>
              {footer}
            </>
          )}

          {/* Step 3 — Execute */}
          {step === 3 && preview && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Ready to execute", "Bereit zur Ausführung")}</h2>
              <div className="grid grid-cols-4 gap-2.5 mb-5">
                <div className="rounded-[10px] border border-border bg-card p-3 text-center">
                  <p className="text-xl font-bold text-status-success">{preview.planned_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Planned", "Geplant")}</p>
                </div>
                <div className="rounded-[10px] border border-border bg-card p-3 text-center">
                  <p className="text-xl font-bold text-status-warning">{preview.skipped_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Skipped", "Übersprungen")}</p>
                </div>
                <div className="rounded-[10px] border border-border bg-card p-3 text-center">
                  <p className="text-xl font-bold text-destructive">{preview.conflict_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Conflicts", "Konflikte")}</p>
                </div>
                <div className="rounded-[10px] border border-border bg-card p-3 text-center">
                  <p className="text-xl font-bold text-foreground">{((preview.scan_summary?.total_size_bytes || 0) / 1e9).toFixed(1)} GB</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Size", "Größe")}</p>
                </div>
              </div>
              <Button className="w-full" size="lg" onClick={() => runApply(true)} disabled={!previewIsCurrent || preview.planned_count === 0}>
                <Check className="h-4 w-4 mr-2" />{t(`Apply — ${preview.planned_count} files`, `Ausführen — ${preview.planned_count} Dateien`)}
              </Button>
              {!previewIsCurrent && <p className="text-xs text-status-warning mt-2">{t("Options changed — go back and run preview again.", "Optionen geändert — zurück und Vorschau neu erstellen.")}</p>}
              {error && <p className="text-sm text-destructive mt-2">{error}</p>}
              {footer}
            </>
          )}
        </>
      )}
    </WizardContainer>
  )
}
