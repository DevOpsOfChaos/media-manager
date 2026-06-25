import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { useT } from "@/lib/i18n"
import type { DoctorReport } from "@/lib/tauri-bridge"
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, ShieldCheck, XCircle } from "lucide-react"

type DoctorCheckMode = "auto" | "manual"

interface DoctorCheckSurfaceProps {
  error: string | null
  excludePatternCount?: number
  includePatternCount?: number
  loading: boolean
  mode: DoctorCheckMode
  onRun?: () => void
  report: DoctorReport | null
  sourceCount: number
}

function severityIcon(severity: string) {
  if (severity === "error") return <XCircle className="h-4 w-4 text-red-500" />
  if (severity === "warning") return <AlertTriangle className="h-4 w-4 text-amber-500" />
  return <CheckCircle2 className="h-4 w-4 text-sky-500" />
}

function severityTone(severity: string): string {
  if (severity === "error") return "border-red-300/70 bg-red-50 text-red-950 dark:border-red-800/60 dark:bg-red-950/20 dark:text-red-100"
  if (severity === "warning") return "border-amber-300/70 bg-amber-50 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-100"
  return "border-sky-300/70 bg-sky-50 text-sky-950 dark:border-sky-800/60 dark:bg-sky-950/20 dark:text-sky-100"
}

function statusLabel(t: (en: string, de: string) => string, loading: boolean, error: string | null, report: DoctorReport | null): string {
  if (loading) return t("Checking", "Prüft")
  if (error?.includes("Desktop bridge unavailable")) return t("Unavailable", "Nicht verfügbar")
  if (error) return t("Failed", "Fehlgeschlagen")
  if (!report) return t("Not checked", "Nicht geprüft")
  if (report.summary.error_count > 0 || !report.ready) return t("Blocked", "Blockiert")
  if (report.summary.warning_count > 0) return t("Review", "Prüfen")
  return t("Ready", "Bereit")
}

function statusClass(error: string | null, report: DoctorReport | null): string {
  if (error?.includes("Desktop bridge unavailable")) return "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-300"
  if (error || (report && (report.summary.error_count > 0 || !report.ready))) return "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/20 dark:text-red-300"
  if (report && report.summary.warning_count > 0) return "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-300"
  if (report) return "border-green-300 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950/20 dark:text-green-300"
  return "border-border bg-muted/40 text-muted-foreground"
}

export function DoctorCheckSurface({
  error,
  excludePatternCount = 0,
  includePatternCount = 0,
  loading,
  mode,
  onRun,
  report,
  sourceCount,
}: DoctorCheckSurfaceProps) {
  const t = useT()
  const checkedFileCount = report?.summary.included_file_count || report?.summary.scanned_file_count || 0
  const diagnostics = report?.diagnostics ?? []
  const status = statusLabel(t, loading, error, report)
  const filtersActive = includePatternCount > 0 || excludePatternCount > 0
  const canRun = sourceCount > 0 && !loading

  if (mode === "auto" && sourceCount === 0 && !loading && !report && !error) {
    return null
  }

  return (
    <Card className={`overflow-hidden border ${statusClass(error, report)}`}>
      <CardHeader className="space-y-3 pb-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2 text-sm">
              {loading ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <ShieldCheck className="h-4 w-4 text-primary" />}
              {t("Readiness check", "Bereitschaftsprüfung")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              {report?.next_action || (loading
                ? t("Checking source access, target readiness and active filters.", "Prüft Quellenzugriff, Zielbereitschaft und aktive Filter.")
                : t("Run this before executing file changes.", "Vor Dateiänderungen ausführen."))}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className={statusClass(error, report)}>{status}</Badge>
            {mode === "manual" && (
              <Button size="sm" variant="outline" onClick={onRun} disabled={!canRun}>
                {loading ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-2 h-3.5 w-3.5" />}
                {report || error ? t("Run again", "Erneut prüfen") : t("Run check", "Prüfung starten")}
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {sourceCount === 0 && (
          <div className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
            {t("Select at least one source before running the check.", "Wähle mindestens eine Quelle, bevor du die Prüfung startest.")}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-red-300/70 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-800/60 dark:bg-red-950/20 dark:text-red-100">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {(loading || report) && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-md border border-border/70 bg-background/70 px-3 py-2">
              <p className="text-base font-semibold">{loading && !report ? "..." : checkedFileCount.toLocaleString()}</p>
              <p className="text-[11px] text-muted-foreground">{includePatternCount > 0 ? t("Included", "Einbezogen") : t("Files", "Dateien")}</p>
            </div>
            <div className="rounded-md border border-border/70 bg-background/70 px-3 py-2">
              <p className="text-base font-semibold">{report?.summary.source_count ?? sourceCount}</p>
              <p className="text-[11px] text-muted-foreground">{t("Sources", "Quellen")}</p>
            </div>
            <div className="rounded-md border border-border/70 bg-background/70 px-3 py-2">
              <p className="text-base font-semibold text-red-600 dark:text-red-400">{report?.summary.error_count ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">{t("Errors", "Fehler")}</p>
            </div>
            <div className="rounded-md border border-border/70 bg-background/70 px-3 py-2">
              <p className="text-base font-semibold text-amber-600 dark:text-amber-400">{report?.summary.warning_count ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">{t("Warnings", "Warnungen")}</p>
            </div>
          </div>
        )}

        {filtersActive && (
          <div className="flex flex-wrap gap-2 text-xs">
            {includePatternCount > 0 && <Badge variant="secondary">{includePatternCount} {t("include filters", "Include-Filter")}</Badge>}
            {excludePatternCount > 0 && <Badge variant="secondary">{excludePatternCount} {t("exclude filters", "Exclude-Filter")}</Badge>}
          </div>
        )}

        {diagnostics.length > 0 && (
          <div className="space-y-2">
            {diagnostics.slice(0, 4).map((diagnostic) => (
              <div key={`${diagnostic.severity}:${diagnostic.code}:${diagnostic.message}`} className={`flex gap-2 rounded-md border px-3 py-2 text-xs ${severityTone(diagnostic.severity)}`}>
                <div className="mt-0.5 shrink-0">{severityIcon(diagnostic.severity)}</div>
                <div className="min-w-0 space-y-1">
                  <p className="font-medium">{diagnostic.message}</p>
                  {diagnostic.path && <p className="break-all text-[11px] opacity-80">{diagnostic.path}</p>}
                  {diagnostic.hint && <p className="text-[11px] opacity-80">{diagnostic.hint}</p>}
                </div>
              </div>
            ))}
            {diagnostics.length > 4 && (
              <p className="text-xs text-muted-foreground">
                {t(`+${diagnostics.length - 4} more findings`, `+${diagnostics.length - 4} weitere Hinweise`)}
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
