// desktop/src/pages/RenamePage.tsx
// Visual refresh — styled preset cards, token chips, conflict banner, all logic preserved

import { useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { useProgress } from "@/lib/progress-context"
import { useSimulatedProgress } from "@/lib/use-simulated-progress"
import { isTauriAppAvailable, renamePreview, renameApply } from "@/lib/tauri-bridge"
import { userFriendlyError } from "@/lib/error-utils"
import { WizardContainer } from "@/components/shared/WizardContainer"
import { SourceDetector } from "@/components/shared/SourceDetector"
import { PreCheckPanel } from "@/components/shared/PreCheckPanel"
import { ExecutionProgress } from "@/components/shared/ExecutionProgress"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Check, RotateCcw, Pencil, Heart, Coffee, ChevronRight, Zap, AlertTriangle } from "lucide-react"
import { PAYPAL_DONATE_URL } from "@/lib/external-links"

// ── Constants ─────────────────────────────────────────────────────────────────

const TEMPLATES = [
  { id: "date-name",   label: "Date + Time + Original",  labelDe: "Datum + Uhrzeit + Original", pattern: "{date:%Y-%m-%d_%H-%M-%S}_{stem}",          example: "2024-05-26_14-03-22_IMG_0001.jpg" },
  { id: "camera-date", label: "Camera + Date + Time",    labelDe: "Kamera + Datum + Uhrzeit",    pattern: "{camera}_{date:%Y-%m-%d_%H-%M-%S}_{stem}", example: "iPhone_2024-05-26_14-03-22_IMG_0001.jpg" },
  { id: "date-only",   label: "Date + Time",             labelDe: "Datum + Uhrzeit",             pattern: "{date:%Y%m%d_%H%M%S}_{stem}",              example: "20240526_140322_IMG_0001.jpg" },
  { id: "year-date",   label: "Year / Date + Time",      labelDe: "Jahr / Datum + Uhrzeit",      pattern: "{date:%Y}/{date:%Y-%m-%d_%H-%M-%S}_{stem}", example: "2024/2024-05-26_14-03-22_IMG_0001.jpg" },
]

const TOKENS = [
  { token: "{date:%Y-%m-%d}", label: "2024-05-26" },
  { token: "{date:%Y-%m-%d_%H-%M-%S}", label: "2024-05-26_14-03-22" },
  { token: "{date:%Y%m%d}",  label: "20240526"   },
  { token: "{date:%Y%m%d_%H%M%S}",  label: "20240526_140322"   },
  { token: "{date:%Y}",      label: "2024"        },
  { token: "{date:%B}",      label: "May"         },
  { token: "{stem}",         label: "IMG_0001"    },
  { token: "{camera}",       label: "iPhone"      },
  { token: "{ext}",          label: ".jpg"        },
]

const RENAME_PHASES = [
  { nameEn: "Scanning files...",   nameDe: "Dateien werden gescannt...", endAt: 30, increment: 0.5 },
  { nameEn: "Resolving dates...",  nameDe: "Daten werden aufgelöst...", endAt: 70, increment: 0.3 },
  { nameEn: "Building plan...",    nameDe: "Plan wird erstellt...",     endAt: 98, increment: 0.2 },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildRenameOptions(options: { sourceDir: string; pattern: string; recursive: boolean; includeHidden: boolean }) {
  return { source_dir: options.sourceDir, pattern: options.pattern, recursive: options.recursive, include_hidden: options.includeHidden }
}

function buildRenameOptionsSignature(options: ReturnType<typeof buildRenameOptions>): string { return JSON.stringify(options) }

function renderPatternPreview(pattern: string): string {
  const rendered = pattern
    .replace("{date:%Y-%m-%d_%H-%M-%S}", "2024-05-26_14-03-22")
    .replace("{date:%Y%m%d_%H%M%S}", "20240526_140322")
    .replace("{date:%Y-%m-%d}", "2024-05-26")
    .replace("{date:%Y%m%d}", "20240526")
    .replace("{date:%Y}", "2024")
    .replace("{date:%B}", "May")
    .replace("{stem}", "IMG_0001")
    .replace("{camera}", "iPhone")
    .replace("{ext}", ".jpg")
  return rendered.toLowerCase().endsWith(".jpg") ? rendered : `${rendered}.jpg`
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function RenamePage() {
  const t = useT()
  const navigate = useNavigate()
  const { startProgress: startGlobal, updateProgress: updateGlobal, finishProgress: finishGlobal } = useProgress()
  const { phase, progress, log, start: startSim, complete: completeSim } = useSimulatedProgress(RENAME_PHASES)

  const [preview, setPreview]                   = useState<any>(null)
  const [previewSignature, setPreviewSignature] = useState<string | null>(null)
  const [result, setResult]                     = useState<any>(null)
  const [loading, setLoading]                   = useState(false)
  const [error, setError]                       = useState<string | null>(null)
  const [executing, setExecuting]               = useState(false)
  const [showSuccess, setShowSuccess]           = useState(false)

  const [sourceDir,     setSourceDir]     = useState("")
  const [pattern,       setPattern]       = useState("{date:%Y-%m-%d_%H-%M-%S}_{stem}")
  const [recursive,     setRecursive]     = useState(true)
  const [includeHidden, setIncludeHidden] = useState(false)

  const currentOptions          = useMemo(() => buildRenameOptions({ sourceDir, pattern, recursive, includeHidden }), [includeHidden, pattern, recursive, sourceDir])
  const currentOptionsSignature = useMemo(() => buildRenameOptionsSignature(currentOptions), [currentOptions])
  const previewIsCurrent = previewSignature === currentOptionsSignature

  useEffect(() => { setPreview(null); setPreviewSignature(null); setResult(null); setShowSuccess(false) }, [currentOptionsSignature])

  const runPreview = async () => {
    if (!isTauriAppAvailable()) { setError(t("Desktop bridge unavailable in browser preview.", "Desktop-Bridge in der Browser-Vorschau nicht verfügbar.")); return false }
    setLoading(true); setError(null); startSim()
    try { const r = await renamePreview(currentOptions); completeSim(); setPreview(r); setPreviewSignature(currentOptionsSignature); return true }
    catch (e) { setError(userFriendlyError(e).message || String(e)); return false }
    finally { setLoading(false) }
  }

  const runApply = async () => {
    if (!isTauriAppAvailable()) { setError(t("Desktop bridge unavailable in browser preview.", "Desktop-Bridge in der Browser-Vorschau nicht verfügbar.")); return }
    if (!preview || !previewIsCurrent) { setError(t("Run a current preview before executing.", "Führe vor der Ausführung eine aktuelle Vorschau aus.")); return }
    if (preview.planned_count === 0) { setError(t("The current preview has no files to execute.", "Die aktuelle Vorschau enthält keine ausführbaren Dateien.")); return }
    setExecuting(true); setError(null)
    startSim()
    startGlobal(t("Renaming...", "Benenne um..."), preview?.planned_count || 100)
    try { const r = await renameApply(currentOptions); completeSim(); updateGlobal(100); setResult(r); setShowSuccess(true) }
    catch (e) { setError(userFriendlyError(e).message || String(e)) }
    finally { setTimeout(() => finishGlobal(), 500); setExecuting(false) }
  }

  const startOver = () => { setShowSuccess(false); setPreview(null); setPreviewSignature(null); setResult(null); setError(null) }

  if (showSuccess && result) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="text-center space-y-5 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-status-success/12 flex items-center justify-center mx-auto">
            <Check className="h-8 w-8 text-status-success" />
          </div>
          <h2 className="text-xl font-bold">{t("Renaming complete!", "Umbenennung abgeschlossen!")}</h2>
          <div className="flex gap-6 justify-center">
            <div className="text-center"><p className="text-2xl font-bold text-status-success">{result.renamed_count || 0}</p><p className="text-xs text-muted-foreground">{t("Renamed", "Umbenannt")}</p></div>
            {(result.skipped_count || 0) > 0 && <div className="text-center"><p className="text-2xl font-bold text-status-warning">{result.skipped_count}</p><p className="text-xs text-muted-foreground">{t("Skipped", "Übersprungen")}</p></div>}
            {(result.error_count || 0) > 0 && <div className="text-center"><p className="text-2xl font-bold text-destructive">{result.error_count}</p><p className="text-xs text-muted-foreground">{t("Errors", "Fehler")}</p></div>}
          </div>
          <div className="rounded-xl border border-status-warning/20 bg-status-warning/8 p-4 space-y-3">
            <Heart className="h-5 w-5 text-status-error mx-auto" fill="currentColor" />
            <p className="text-sm">{t("Enjoying Media Manager?", "Gefällt dir Media Manager?")}</p>
            <div className="flex gap-2 justify-center">
              <a href={PAYPAL_DONATE_URL} target="_blank" rel="noopener noreferrer"><Button size="sm" className="gap-1.5"><Coffee className="h-3 w-3" />{t("Donate", "Spenden")}</Button></a>
              <a href="https://github.com/mries/media-manager" target="_blank"><Button variant="outline" size="sm">⭐ Star</Button></a>
            </div>
          </div>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={startOver}><RotateCcw className="h-4 w-4 mr-1" />{t("Rename more", "Weitere umbenennen")}</Button>
            <Button onClick={() => navigate("/library")}>{t("View Library", "Bibliothek ansehen")}<ChevronRight className="h-4 w-4 ml-1" /></Button>
          </div>
        </div>
      </div>
    )
  }

  if (executing) {
    return (
      <div className="max-w-xl mx-auto p-6">
        <ExecutionProgress phase={phase} totalPhases={3} progress={progress} log={log} fileCount={preview?.planned_count || 0} etaSeconds={0} onMiniMode={() => {}} toolName="rename" />
      </div>
    )
  }

  return (
    <WizardContainer steps={[
      { id: "source",  label: "Select source", labelDe: "Quelle wählen" },
      { id: "pattern", label: "Pattern",        labelDe: "Muster"        },
      { id: "options", label: "Options",        labelDe: "Optionen"      },
      { id: "execute", label: "Execute",        labelDe: "Ausführen"     },
    ]}>
      {({ step, goNext, goBack, footer }) => (
        <>
          {/* Step 0 — Source */}
          {step === 0 && (
            <>
              <div className="text-center mb-6">
                <Pencil className="h-10 w-10 text-primary mx-auto mb-3" />
                <h2 className="text-xl font-bold">{t("Rename files", "Dateien umbenennen")}</h2>
                <p className="text-sm text-muted-foreground mt-1">{t("Batch rename files using dates and metadata.", "Dateien automatisch umbenennen mit Datum und Metadaten.")}</p>
              </div>
              <SourceDetector value={sourceDir} onChange={setSourceDir} showTarget={false} />
              <div className="mt-6">
                <Button className="w-full" size="lg" onClick={goNext} disabled={!sourceDir}>
                  {t("Next: Pattern", "Weiter: Muster")} <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 1 — Pattern */}
          {step === 1 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Choose pattern", "Muster wählen")}</h2>

              {/* Preset cards */}
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                {TEMPLATES.map(tpl => (
                  <button
                    key={tpl.id}
                    onClick={() => setPattern(tpl.pattern)}
                    className={`text-left p-3 rounded-xl border-2 transition-all flex flex-col gap-1.5 ${
                      pattern === tpl.pattern
                        ? "border-primary bg-primary/8 ring-1 ring-primary/20"
                        : "border-border hover:border-primary/30"
                    }`}
                  >
                    <p className="text-sm font-medium">{t(tpl.label, tpl.labelDe)}</p>
                    <code className="text-[10px] text-primary/80 bg-muted/60 px-1.5 py-0.5 rounded font-mono block">{tpl.example}</code>
                  </button>
                ))}
              </div>

              {/* Custom input + tokens */}
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground">{t("Custom pattern", "Eigenes Muster")}</label>
                <Input value={pattern} onChange={e => setPattern(e.target.value)} className="text-xs font-mono" />
                <div className="flex flex-wrap gap-1">
                  {TOKENS.map(tk => (
                    <button
                      key={tk.token}
                      onClick={() => setPattern(p => p + tk.token)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-muted hover:bg-primary/10 border border-border/60 font-mono text-muted-foreground hover:text-primary transition-colors"
                    >
                      {tk.token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live preview */}
              {pattern && (
                <div className="mt-3 rounded-lg border border-border/50 bg-muted/30 px-3 py-2">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1">{t("Preview", "Vorschau")}</p>
                  <p className="text-xs font-mono text-primary/80">IMG_0001.jpg → {renderPatternPreview(pattern)}</p>
                </div>
              )}

              <div className="flex justify-between mt-5">
                <Button variant="outline" onClick={goBack}>{t("Back", "Zurück")}</Button>
                <Button onClick={goNext}>{t("Next: Options", "Weiter: Optionen")} <ChevronRight className="h-4 w-4 ml-1" /></Button>
              </div>
              {footer}
            </>
          )}

          {/* Step 2 — Options */}
          {step === 2 && (
            <>
              <h2 className="text-lg font-semibold mb-4">{t("Options", "Optionen")}</h2>
              <PreCheckPanel sourceDirs={[sourceDir]} targetRoot="" command="rename" />
              <div className="mt-4 space-y-3">
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={recursive} onChange={e => setRecursive(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
                  {t("Include subfolders", "Unterordner einbeziehen")}
                </label>
                <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={includeHidden} onChange={e => setIncludeHidden(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
                  {t("Include hidden files", "Versteckte Dateien einbeziehen")}
                </label>
              </div>
              <div className="flex gap-2 mt-5">
                <Button variant="outline" onClick={goBack}>{t("Back", "Zurück")}</Button>
                <Button className="flex-1" onClick={async () => { const ok = await runPreview(); if (ok) goNext() }} disabled={loading}>
                  {loading ? t("Scanning...", "Scanne...") : t("Preview", "Vorschau")}
                </Button>
                <Button variant="secondary" className="flex-1 gap-1.5" onClick={runApply} disabled={!preview || !previewIsCurrent || preview.planned_count === 0}>
                  <Zap className="h-4 w-4" /> {t("Direct execute", "Direkt ausführen")}
                </Button>
              </div>
              {preview && !previewIsCurrent && (
                <p className="text-xs text-status-warning mt-2">{t("Options changed — run preview again.", "Optionen geändert — Vorschau erneut ausführen.")}</p>
              )}
              {error && <p className="text-sm text-destructive mt-2">{error}</p>}
              {footer}
            </>
          )}

          {/* Step 3 — No preview */}
          {step === 3 && !preview && (
            <>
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

              {/* Conflict warning */}
              {(preview.conflict_count || 0) > 0 && (
                <div className="mb-4 flex items-center gap-2.5 rounded-lg border border-status-warning/30 bg-status-warning/8 px-4 py-2.5">
                  <AlertTriangle className="h-4 w-4 text-status-warning shrink-0" />
                  <p className="text-sm text-status-warning">
                    {t(`${preview.conflict_count} naming conflict${preview.conflict_count > 1 ? "s" : ""} detected — review before applying`, `${preview.conflict_count} Namenskonflikt${preview.conflict_count > 1 ? "e" : ""} erkannt — vor dem Anwenden prüfen`)}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-4 gap-2.5 mb-5">
                <div className="rounded-xl border border-border bg-card p-3 text-center">
                  <p className="text-2xl font-bold text-status-success">{preview.planned_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Planned", "Geplant")}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 text-center">
                  <p className="text-2xl font-bold text-status-warning">{preview.skipped_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Skipped", "Übersprungen")}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 text-center">
                  <p className="text-2xl font-bold text-destructive">{preview.conflict_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Conflicts", "Konflikte")}</p>
                </div>
                <div className="rounded-xl border border-border bg-card p-3 text-center">
                  <p className="text-2xl font-bold text-destructive">{preview.error_count}</p>
                  <p className="text-[10px] text-muted-foreground mt-1">{t("Errors", "Fehler")}</p>
                </div>
              </div>

              <div className="flex gap-2">
                <Button variant="outline" onClick={goBack}>{t("Back", "Zurück")}</Button>
                <Button className="flex-1" size="lg" onClick={runApply} disabled={!previewIsCurrent || preview.planned_count === 0}>
                  <Check className="h-4 w-4 mr-2" />{t(`Apply — ${preview.planned_count} files`, `Ausführen — ${preview.planned_count} Dateien`)}
                </Button>
              </div>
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
