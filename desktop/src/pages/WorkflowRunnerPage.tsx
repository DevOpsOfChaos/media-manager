import { useState, useCallback, useMemo, useEffect, useRef } from "react"
import { useT } from "@/lib/i18n"
import { userFriendlyError } from "@/lib/error-utils"
import { useFirstRunHint } from "@/lib/use-first-run-hint"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { organizePreview, organizeApply, duplicateScan, duplicatesApply, libraryBrowse, peopleScan, tripApply } from "@/lib/tauri-bridge"
import type { DuplicatesPreviewResponse } from "@/types"
import { PreflightCheck } from "@/components/shared/PreflightCheck"
import { PageHeader } from "@/components/layout/PageHeader"

import { Play, CheckCircle2, Loader2, XCircle, ArrowLeftRight } from "lucide-react"
import { open } from "@tauri-apps/plugin-dialog"
import { getDefaultSourceDir, saveSourceDir } from "@/lib/source-dir"

type StepStatus = "pending" | "running" | "done" | "error" | "skipped"

interface WorkflowStep {
  key: string
  label: string
  status: StepStatus
  summary?: string
}

function normalizeDirectory(value: string): string {
  return value.trim().replace(/[\\/]+$/, "")
}

function areSameDirectory(left: string, right: string): boolean {
  return normalizeDirectory(left).toLowerCase() === normalizeDirectory(right).toLowerCase()
}

function formatLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function buildChildPath(root: string, child: string): string {
  const normalizedRoot = normalizeDirectory(root)
  return normalizedRoot ? `${normalizedRoot}/${child}` : child
}

function buildWorkflowSteps(
  t: (en: string, de: string) => string,
  includePeople: boolean,
  includeTrip: boolean,
): WorkflowStep[] {
  const baseSteps: WorkflowStep[] = [
    { key: "organize", label: t("Organize Files", "Dateien organisieren"), status: "pending" },
    { key: "duplicates", label: t("Find Duplicates", "Duplikate finden"), status: "pending" },
    { key: "leftovers", label: t("Check Leftovers", "Überreste prüfen"), status: "pending" },
  ]

  if (includePeople) {
    baseSteps.push({ key: "people", label: t("People Scan", "Personenscan"), status: "pending" })
  }
  if (includeTrip) {
    baseSteps.push({ key: "trip", label: t("Create Today's Trip Collection", "Heutige Reisesammlung erstellen"), status: "pending" })
  }

  return baseSteps
}

export default function WorkflowRunnerPage() {
  const t = useT()
  const [sourceDir, setSourceDir] = useState(() => getDefaultSourceDir())
  const [targetDir, setTargetDir] = useState("")
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [includePeople, setIncludePeople] = useState(false)
  const [includeTrip, setIncludeTrip] = useState(false)
  const [organizeInPlace, setOrganizeInPlace] = useState(false)
  const [showHint, dismissHint] = useFirstRunHint("workflow")
  const previousTargetDirRef = useRef("")

  const normalizedSourceDir = useMemo(() => normalizeDirectory(sourceDir), [sourceDir])
  const normalizedTargetDir = useMemo(() => normalizeDirectory(targetDir), [targetDir])
  const sameSourceAndTarget = useMemo(
    () => Boolean(normalizedSourceDir && normalizedTargetDir) && areSameDirectory(normalizedSourceDir, normalizedTargetDir),
    [normalizedSourceDir, normalizedTargetDir],
  )
  const effectiveInPlace = organizeInPlace || sameSourceAndTarget
  const canRunWorkflow = Boolean(normalizedSourceDir && normalizedTargetDir)

  const browseDir = useCallback(async (setter: (v: string) => void) => {
    try {
      const selected = await open({ directory: true, multiple: false, title: t("Select directory", "Verzeichnis auswählen") })
      if (selected && typeof selected === "string") setter(selected)
    } catch { /* dialog may not be available */ }
  }, [t])

  const initialSteps = useMemo(
    () => buildWorkflowSteps(t, includePeople, includeTrip),
    [includePeople, includeTrip, t],
  )
  const [steps, setSteps] = useState<WorkflowStep[]>(initialSteps)

  useEffect(() => {
    if (!running) {
      setSteps(initialSteps)
    }
  }, [initialSteps, running])

  const updateStep = (key: string, update: Partial<WorkflowStep>) => {
    setSteps(prev => prev.map(s => s.key === key ? { ...s, ...update } : s))
  }

  const runWorkflow = useCallback(async () => {
    if (!normalizedSourceDir || !normalizedTargetDir) return

    const nextSteps = buildWorkflowSteps(t, includePeople, includeTrip)
    setSteps(nextSteps)
    setRunning(true)
    setError(null)

    const options = {
      source_dirs: [normalizedSourceDir],
      target_root: normalizedTargetDir,
      pattern: "{year}/{year_month_day}",
      recursive: true,
      include_hidden: false,
      follow_symlinks: false,
      operation_mode: "copy" as const,
      exiftool_path: null,
      include_associated_files: true,
      conflict_policy: "conflict" as const,
      include_patterns: [] as string[],
      exclude_patterns: [] as string[],
      batch_size: 0,
    }

    // Step 1: Organize
    updateStep("organize", { status: "running" })
    try {
      const plan = await organizePreview(options)
      if (plan.planned_count > 0) {
        const result = await organizeApply(options)
        updateStep("organize", {
          status: "done",
          summary: t(`${result.executed_count} files organized (${result.copied_count} copied, ${result.moved_count} moved)`, `${result.executed_count} Dateien organisiert (${result.copied_count} kopiert, ${result.moved_count} verschoben)`),
        })
      } else {
        updateStep("organize", { status: "skipped", summary: t("No files to organize", "Keine Dateien zum Organisieren") })
      }
    } catch (e) {
      const message = userFriendlyError(e).message
      updateStep("organize", { status: "error", summary: message })
      setError(message)
      setRunning(false)
      return
    }

    // Step 3: Duplicates
    updateStep("duplicates", { status: "running" })
    try {
      const dupResult = await duplicateScan({
        source_dirs: [normalizedTargetDir],
        include_patterns: [],
        exclude_patterns: [],
      })
      const groups = (dupResult as DuplicatesPreviewResponse).exact_groups || []
      if (groups.length > 0) {
        const decisions: Record<string, string> = {}
        for (const g of groups) {
          if (g.files?.length > 1) {
            decisions[`${g.file_size}:${g.full_digest}`] = g.files[0]
          }
        }
        if (Object.keys(decisions).length > 0) {
          const delResult = await duplicatesApply({
            source_dirs: [normalizedTargetDir],
            decisions,
            mode: "delete",
          })
          updateStep("duplicates", {
            status: "done",
            summary: t(`${delResult.executed_rows} duplicate groups removed`, `${delResult.executed_rows} Duplikatgruppen entfernt`),
          })
        } else {
          updateStep("duplicates", { status: "skipped", summary: t("No duplicates to remove", "Keine Duplikate zum Entfernen") })
        }
      } else {
        updateStep("duplicates", { status: "skipped", summary: t("No duplicates found", "Keine Duplikate gefunden") })
      }
    } catch (e) {
      const message = userFriendlyError(e).message
      updateStep("duplicates", { status: "error", summary: message })
      setError(message)
    }

    // Step 4: Leftovers
    updateStep("leftovers", { status: "running" })
    try {
      const lib = await libraryBrowse({ root_dir: normalizedSourceDir, max_depth: 1 })
      const remaining = lib.files.filter(f => {
        const rel = f.relative.replace(/\\/g, "/")
        return !rel.includes("/")
      })
      if (remaining.length > 0) {
        updateStep("leftovers", {
          status: effectiveInPlace ? "skipped" : "done",
          summary: effectiveInPlace
            ? t(`${remaining.length} top-level files remain in the library root. Review them before another in-place run.`, `${remaining.length} Dateien liegen noch auf oberster Ebene. Vor einem weiteren Direktlauf prüfen.`)
            : t(`${remaining.length} files remain in source. Review them before deleting or re-running organize.`, `${remaining.length} Dateien verbleiben in der Quelle. Vor Löschen oder erneutem Organisieren prüfen.`),
        })
      } else {
        updateStep("leftovers", {
          status: "done",
          summary: effectiveInPlace
            ? t("No loose files remain at the library root", "Keine losen Dateien mehr auf oberster Ebene")
            : t("No leftover files found", "Keine übriggebliebenen Dateien gefunden"),
        })
      }
    } catch (e) {
      const message = userFriendlyError(e).message
      updateStep("leftovers", { status: "error", summary: message })
      setError(message)
    }

    // Optional: People scan
    if (includePeople) {
      updateStep("people", { status: "running" })
      try {
        await peopleScan({ source_dirs: [normalizedTargetDir], incremental: false, force_full: true })
        updateStep("people", { status: "done", summary: t("Face scan complete", "Gesichtsscan abgeschlossen") })
      } catch (e) {
        const message = userFriendlyError(e).message
        updateStep("people", { status: "error", summary: message })
        setError(message)
      }
    }

    if (includeTrip) {
      updateStep("trip", { status: "running" })
      try {
        const today = formatLocalIsoDate()
        await tripApply({
          source_dirs: [normalizedTargetDir],
          target_root: buildChildPath(normalizedTargetDir, "_trips"),
          label: "auto_trip_" + today,
          start_date: today,
          end_date: today,
          use_hardlinks: true,
        })
        updateStep("trip", { status: "done", summary: t("Today's trip collection created", "Heutige Reisesammlung erstellt") })
      } catch (e) {
        const message = userFriendlyError(e).message
        updateStep("trip", { status: "error", summary: message })
        setError(message)
      }
    }

    setRunning(false)
  }, [effectiveInPlace, includePeople, includeTrip, normalizedSourceDir, normalizedTargetDir, t])

  const syncSourceTarget = useCallback((nextSource: string) => {
    setSourceDir(nextSource)
    saveSourceDir(nextSource, false)
    if (effectiveInPlace) {
      setTargetDir(nextSource)
    }
  }, [effectiveInPlace])

  const toggleOrganizeInPlace = useCallback((checked: boolean) => {
    setOrganizeInPlace(checked)
    if (checked) {
      previousTargetDirRef.current = !areSameDirectory(targetDir, sourceDir) ? targetDir : previousTargetDirRef.current
      setTargetDir(sourceDir)
      return
    }

    if (sameSourceAndTarget && previousTargetDirRef.current) {
      setTargetDir(previousTargetDirRef.current)
    }
  }, [sameSourceAndTarget, sourceDir, targetDir])

  const statusIcon = (status: StepStatus) => {
    switch (status) {
      case "running": return <Loader2 className="w-4 h-4 animate-spin text-blue-400" aria-label={status} />
      case "done": return <CheckCircle2 className="w-4 h-4 text-green-400" aria-label={status} />
      case "error": return <XCircle className="w-4 h-4 text-red-400" aria-label={status} />
      case "skipped": return <CheckCircle2 className="w-4 h-4 text-muted-foreground" aria-label={status} />
      default: return <div className="w-4 h-4 rounded-full border-2 border-muted" />
    }
  }

  const statusLabels: Record<string, [string, string]> = {
    pending: [t("Pending", "Ausstehend"), t("Pending", "Ausstehend")],
    running: [t("Running", "Läuft"), t("Running", "Läuft")],
    done: [t("Done", "Fertig"), t("Done", "Fertig")],
    error: [t("Error", "Fehler"), t("Error", "Fehler")],
    skipped: [t("Skipped", "Übersprungen"), t("Skipped", "Übersprungen")],
  }

  const allDone = steps.length > 0 && steps.every(s => s.status === "done" || s.status === "skipped")
  const hasErrors = steps.some(s => s.status === "error")

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">

      <PageHeader
        title={t("Workflow Runner", "Workflow-Ausführung")}
        subtitle={t("Run organize → duplicates → leftovers in sequence.", "Führen Sie Organisieren → Duplikate → Überreste in Folge aus.")}
      />
      {showHint && (
        <div data-hint className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/30 rounded-lg p-3 mb-4 text-sm">
          <p>{t("Run the full pipeline: organize files, find duplicates, and consolidate leftovers — all in one go.", "Führe die gesamte Pipeline aus: Dateien organisieren, Duplikate finden und Überreste konsolidieren — alles in einem Durchgang.")}</p>
          <button onClick={dismissHint}
            className="text-xs text-blue-500 dark:text-blue-400 mt-1 hover:underline">{t("Got it", "Verstanden")}</button>
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">{t("Source & Target", "Quelle & Ziel")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="space-y-1">
            <span className="text-xs font-medium">{t("Source Directory", "Quellverzeichnis")}</span>
            <div className="flex gap-1">
              <Input value={sourceDir} onChange={e => syncSourceTarget(e.target.value)} placeholder="C:\\Photos" className="text-xs flex-1" disabled={running} />
              <Button variant="outline" size="sm" className="text-xs h-8" onClick={() => browseDir(syncSourceTarget)} disabled={running}>{t("Browse", "Durchsuchen")}</Button>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-medium">{t("Target Directory", "Zielverzeichnis")}</span>
            <div className="flex gap-1">
              <Input value={targetDir} onChange={e => setTargetDir(e.target.value)} placeholder="C:\\Organized" className="text-xs flex-1" disabled={running || organizeInPlace} />
              <Button variant="outline" size="sm" className="text-xs h-8" onClick={() => browseDir(setTargetDir)} disabled={running || organizeInPlace}>{t("Browse", "Durchsuchen")}</Button>
            </div>
          </div>
          <label className="flex items-start gap-2 text-sm cursor-pointer rounded-md border border-border/60 bg-muted/20 p-3">
            <input
              type="checkbox"
              checked={organizeInPlace}
              onChange={e => toggleOrganizeInPlace(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span className="flex-1">
              <span className="flex items-center gap-2 font-medium">
                <ArrowLeftRight className="h-4 w-4" />
                {t("Organize inside the source folder", "Direkt im Quellordner organisieren")}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {t("Uses the same folder as source and target, then sorts files into dated subfolders there.", "Verwendet denselben Ordner als Quelle und Ziel und sortiert die Dateien dort in datierte Unterordner.")}
              </span>
            </span>
          </label>
          {effectiveInPlace && (
            <div className="rounded-md border border-amber-300/60 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/20 dark:text-amber-200">
              {sameSourceAndTarget && !organizeInPlace
                ? t("Source and target already match, so this workflow will behave like in-place organize even without the checkbox.", "Quelle und Ziel sind bereits identisch. Dieser Workflow verhält sich daher auch ohne Häkchen wie ein Direktlauf.")
                : t("In-place mode keeps everything in one library root. The leftover check becomes informational instead of a separate destination cleanup.", "Im Direktmodus bleibt alles in einer Bibliothekswurzel. Die Überrest-Prüfung ist dann nur noch informativ statt einer separaten Zielbereinigung.")}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">{t("Optional Steps", "Optionale Schritte")}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={includePeople} onChange={e => setIncludePeople(e.target.checked)} className="w-4 h-4" />
            <span>{t("People Scan", "Personenscan")}</span>
            <span className="text-xs text-muted-foreground">{t("Scan for faces after organizing", "Nach Gesichtern scannen nach dem Organisieren")}</span>
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={includeTrip} onChange={e => setIncludeTrip(e.target.checked)} className="w-4 h-4" />
            <span>{t("Create today's trip collection", "Heutige Reisesammlung erstellen")}</span>
            <span className="text-xs text-muted-foreground">{t("Creates a dated collection in _trips using today's files.", "Erstellt eine datierte Sammlung in _trips mit Dateien von heute.")}</span>
          </label>
        </CardContent>
      </Card>

      <PreflightCheck sourceDirs={normalizedSourceDir ? [normalizedSourceDir] : []} targetRoot={normalizedTargetDir} />

      <Button
        onClick={runWorkflow}
        disabled={running || !canRunWorkflow}
        variant="default"
        size="sm"
        className="w-full"
      >
        {running ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t("Running workflow...", "Workflow läuft...")}</> : <><Play className="w-4 h-4 mr-2" /> {t("Run Full Workflow", "Vollständigen Workflow ausführen")}</>}
      </Button>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      <Card className={allDone && !hasErrors ? "border-green-500/30" : hasErrors ? "border-red-500/30" : ""}>
        <CardHeader><CardTitle className="text-sm">{t("Progress", "Fortschritt")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {steps.map(step => (
            <div key={step.key} className="flex items-center gap-3 p-2 rounded bg-muted/30 transition-all duration-300 animate-in fade-in slide-in-from-bottom-1">
              {statusIcon(step.status)}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">{step.label}</p>
                {step.summary && <p className="text-xs text-muted-foreground truncate">{step.summary}</p>}
              </div>
              <Badge variant={step.status === "done" ? "default" : step.status === "error" ? "destructive" : "secondary"} className="text-xs">
                {statusLabels[step.status]?.[0] ?? step.status}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      {allDone && !hasErrors && (
        <Card className="border-green-500/30">
          <CardHeader><CardTitle className="text-sm text-green-400">{t("Workflow Complete", "Workflow abgeschlossen")}</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {t("All steps finished. Check History for undo options or run another workflow.", "Alle Schritte abgeschlossen. Prüfen Sie den Verlauf für Rückgängig-Optionen oder führen Sie einen weiteren Workflow aus.")}
            </p>
          </CardContent>
        </Card>
      )}

      {hasErrors && !running && (
        <Card className="border-red-500/30">
          <CardHeader><CardTitle className="text-sm text-red-400">{t("Workflow finished with issues", "Workflow mit Problemen beendet")}</CardTitle></CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {t("At least one step failed. Review the red step rows before re-running the workflow.", "Mindestens ein Schritt ist fehlgeschlagen. Prüfe die roten Schritte vor einem erneuten Lauf.")}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
