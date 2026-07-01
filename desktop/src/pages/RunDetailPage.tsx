// desktop/src/pages/RunDetailPage.tsx
// Visual refresh — 3 stat cards at top, file table, undo sidebar panel, all logic preserved

import { useCallback, useEffect, useState } from "react"
import { useParams, useNavigate } from "react-router-dom"
import { RotateCcw, Download, ArrowRight, ArrowLeft, FileText } from "lucide-react"
import { useT } from "@/lib/i18n"
import { toast } from "@/lib/toast"
import { PageHeader } from "@/components/layout/PageHeader"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { historyGet, undoPreview, undoApply, type HistoryDetail } from "@/lib/tauri-bridge"
import type { UndoExecutionResult } from "@/types"
import { convertFileSrc } from "@tauri-apps/api/core"

function getActionCount(detail: HistoryDetail) {
  const actions = detail.report_outcome?.actions
  return Array.isArray(actions) ? actions.length : 0
}

export default function RunDetailPage() {
  const t = useT()
  const { runId } = useParams<{ runId: string }>()
  const navigate = useNavigate()
  const [detail, setDetail] = useState<HistoryDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [undoLoading, setUndoLoading] = useState(false)
  const [undoPreviewResult, setUndoPreviewResult] = useState<UndoExecutionResult | null>(null)
  const [undoResult, setUndoResult] = useState<UndoExecutionResult | null>(null)

  const load = useCallback(async () => {
    if (!runId) return
    setLoading(true); setError(null)
    try { const result = await historyGet(runId); setDetail(result) }
    catch (err) { setError(String(err)) }
    finally { setLoading(false) }
  }, [runId])

  useEffect(() => { load() }, [load])

  const handleUndoPreview = useCallback(async () => {
    if (!detail?.has_journal || !runId) return
    setUndoLoading(true)
    try { const preview = await undoPreview(runId); setUndoPreviewResult(preview) }
    catch (e) { setError(String(e)) }
    finally { setUndoLoading(false) }
  }, [runId, detail?.has_journal])

  const handleUndoApply = useCallback(async () => {
    if (!runId) return
    setUndoLoading(true)
    try { const result = await undoApply(runId); setUndoResult(result); setUndoPreviewResult(null) }
    catch (e) { setError(String(e)) }
    finally { setUndoLoading(false) }
  }, [runId])

  const handleExportRun = useCallback(() => {
    if (!detail) return
    const blob = new Blob([JSON.stringify(detail, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a"); a.href = url; a.download = `run-${detail.run_id}.json`
    document.body.appendChild(a); a.click(); document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast("success", t("Run exported as JSON", "Durchlauf als JSON exportiert"))
  }, [detail, t])

  useEffect(() => {
    if (!undoPreviewResult || undoResult) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setUndoPreviewResult(null)
      if (e.key === "Enter") handleUndoApply()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [undoPreviewResult, undoResult, handleUndoApply])

  const modeLabel = detail?.mode === "apply" ? t("Applied", "Angewendet") : detail?.mode === "preview" ? t("Preview", "Vorschau") : "—"
  const isApply = detail?.mode === "apply"
  const actionCount = detail ? getActionCount(detail) : 0

  return (
    <>
      <PageHeader title={detail?.command ?? t("Run Detail", "Durchlauf-Detail")} subtitle={`#${runId ?? ""}`}>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={() => navigate("/history")}>
          <ArrowLeft className="h-3 w-3" />{t("History", "Verlauf")}
        </Button>
        <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={load} disabled={loading}>
          {loading ? t("Loading...", "Lädt...") : t("Refresh", "Aktualisieren")}
        </Button>
        {detail && (
          <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5" onClick={handleExportRun}>
            <Download className="h-3 w-3" />{t("Export JSON", "JSON exportieren")}
          </Button>
        )}
      </PageHeader>

      <main className="flex-1 overflow-y-auto">
        <div className="p-5 space-y-4 max-w-6xl">

          {error && <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</div>}

          {loading && !detail && (
            <div className="flex items-center justify-center py-16 gap-3 text-muted-foreground">
              <div className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <span className="text-sm">{t("Loading run details...", "Lade Durchlauf-Details...")}</span>
            </div>
          )}

          {detail && (
            <>
              {/* Stat cards row */}
              <div className="grid grid-cols-3 gap-3">
                <StatCard label={t("Files Processed", "Verarbeitete Dateien")} value={actionCount} />
                <StatCard label={t("Files Changed", "Geänderte Dateien")} value={Math.max(0, actionCount - (detail.errors?.length ?? 0))} color="text-primary" />
                <div className="rounded-xl border border-border bg-card px-4 py-3">
                  <div className="flex items-center gap-2 mb-1">
                    <div className={`h-2 w-2 rounded-full ${detail.valid ? "bg-status-success" : "bg-destructive"}`} />
                    <span className={`text-sm font-semibold ${isApply ? "text-status-success" : "text-muted-foreground"}`}>{modeLabel}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {detail.created_at_utc ? new Date(detail.created_at_utc).toLocaleString() : "—"}
                  </p>
                </div>
              </div>

              {/* Main content: table + sidebar */}
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_272px] gap-4">

                {/* File table */}
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-border flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{t("Overview", "Übersicht")}</h2>
                  </div>

                  {/* Overview fields */}
                  <div className="px-4 py-3 divide-y divide-border/50">
                    <InfoRow label={t("Run ID", "Durchlauf-ID")} value={detail.run_id} mono />
                    <InfoRow label={t("Command", "Befehl")} value={detail.command ?? "—"} />
                    <InfoRow label={t("Status", "Status")} value={detail.status ?? "—"} />
                    <InfoRow label={t("Exit code", "Exit-Code")} value={detail.exit_code !== null ? String(detail.exit_code) : "—"} />
                    {detail.next_action && <InfoRow label={t("Next action", "Nächste Aktion")} value={detail.next_action} />}
                    <InfoRow label={t("Valid", "Gültig")} value={detail.valid ? t("Yes", "Ja") : t("No", "Nein")} />
                  </div>

                  {/* Summary */}
                  {detail.summary && (
                    <>
                      <div className="px-4 py-2 border-t border-border">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Summary", "Zusammenfassung")}</p>
                      </div>
                      <pre className="px-4 pb-4 whitespace-pre-wrap text-xs font-mono text-muted-foreground max-h-48 overflow-y-auto">{detail.summary}</pre>
                    </>
                  )}

                  {/* Command JSON */}
                  {detail.command_json && (
                    <>
                      <div className="px-4 py-2 border-t border-border">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Command Args", "Befehlsargumente")}</p>
                      </div>
                      <pre className="px-4 pb-4 whitespace-pre-wrap text-xs font-mono text-muted-foreground max-h-40 overflow-y-auto">{JSON.stringify(detail.command_json, null, 2)}</pre>
                    </>
                  )}

                  {detail.errors.length > 0 && (
                    <div className="mx-4 mb-4 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      {detail.errors.join("; ")}
                    </div>
                  )}
                </div>

                {/* Undo sidebar */}
                <div className="flex flex-col gap-3">

                  {/* Undo card */}
                  <div className="rounded-xl border border-border bg-card overflow-hidden">
                    <div className="px-4 py-3 border-b border-border">
                      <p className="text-sm font-semibold">{t("Undo this run", "Rückgängig machen")}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {detail.has_journal
                          ? t("Journal available — reversible", "Journal verfügbar — umkehrbar")
                          : t("No journal — cannot undo", "Kein Journal — nicht umkehrbar")}
                      </p>
                    </div>
                    <div className="px-4 py-3 flex flex-col gap-2">
                      {detail.has_journal ? (
                        <>
                          <Button variant="outline" size="sm" className="h-8 text-xs w-full gap-1.5" onClick={handleUndoPreview} disabled={undoLoading}>
                            <FileText className="h-3 w-3" />
                            {t("Preview undo", "Vorschau")}
                          </Button>
                          <Button variant="destructive" size="sm" className="h-8 text-xs w-full gap-1.5" onClick={handleUndoApply} disabled={undoLoading}>
                            <RotateCcw className="h-3 w-3" />
                            {undoLoading ? t("Undoing...", "Rückgängig...") : t("Apply Undo", "Rückgängig anwenden")}
                          </Button>
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">{t("This run has no journal file.", "Dieser Durchlauf hat keine Journal-Datei.")}</p>
                      )}
                    </div>
                  </div>

                  {/* Journal info */}
                  {detail.has_journal && (
                    <div className="rounded-xl border border-border bg-card px-4 py-3">
                      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">{t("Journal", "Journal")}</p>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-1.5 rounded-full bg-status-success shrink-0" />
                        <span className="text-xs text-status-success">{t("Available", "Verfügbar")}</span>
                      </div>
                      <p className="text-[10px] font-mono text-muted-foreground mt-1">.mm-journal/{runId}.json</p>
                    </div>
                  )}

                  {/* Report outcome */}
                  {detail.report_outcome && (
                    <div className="rounded-xl border border-border bg-card overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-border">
                        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Outcome", "Ergebnis")}</p>
                      </div>
                      <pre className="px-4 py-3 whitespace-pre-wrap text-xs font-mono text-muted-foreground max-h-48 overflow-y-auto">{JSON.stringify(detail.report_outcome, null, 2)}</pre>
                    </div>
                  )}
                </div>
              </div>

              {/* Undo preview panel */}
              {undoPreviewResult && !undoResult && (
                <div className="rounded-xl border border-status-warning/40 bg-status-warning/8 overflow-hidden">
                  <div className="px-4 py-3 border-b border-status-warning/20 flex items-center justify-between">
                    <p className="text-sm font-semibold text-status-warning">{t("Undo Preview", "Rückgängig-Vorschau")}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{t("Enter to confirm · Esc to cancel", "Enter = bestätigen · Esc = abbrechen")}</span>
                      <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setUndoPreviewResult(null)}>{t("Cancel", "Abbrechen")}</Button>
                      <Button size="sm" className="h-7 text-xs gap-1.5" onClick={handleUndoApply} disabled={undoLoading}>
                        <RotateCcw className="h-3 w-3" />
                        {undoLoading ? t("Undoing...", "Rückgängig...") : t("Confirm Undo", "Bestätigen")}
                      </Button>
                    </div>
                  </div>
                  <div className="px-4 py-3 text-sm">
                    <p className="text-muted-foreground text-xs mb-3">
                      {t(`${undoPreviewResult.reversible_entry_count} of ${undoPreviewResult.planned_count} operations can be reversed.`, `${undoPreviewResult.reversible_entry_count} von ${undoPreviewResult.planned_count} Operationen können umgekehrt werden.`)}
                    </p>
                    {undoPreviewResult.entries.length > 0 && (
                      <div className="max-h-64 overflow-y-auto rounded-lg border border-border divide-y divide-border">
                        {undoPreviewResult.entries.map((entry, i) => (
                          <div key={i} className="flex items-center gap-3 px-3 py-2 text-xs">
                            {entry.source_path && /\.(jpg|jpeg|png|gif|webp|bmp|heic|heif|avif)$/i.test(entry.source_path) && (
                              <img src={convertFileSrc(entry.source_path)} alt="" className="w-8 h-8 rounded object-cover bg-muted shrink-0" width="32" height="32" decoding="async" />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-muted-foreground truncate">{entry.source_path?.split(/[\\/]/).pop() || entry.source_path}</span>
                                {entry.target_path && (<><ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground/40" /><span className="font-mono text-muted-foreground truncate">{entry.target_path?.split(/[\\/]/).pop() || entry.target_path}</span></>)}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <Badge variant="secondary" className="text-[9px] px-1 py-0">{entry.action}</Badge>
                                <span className="text-[10px] text-muted-foreground">{entry.outcome}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Undo result */}
              {undoResult && (
                <div className={`rounded-xl border overflow-hidden ${undoResult.error_count === 0 ? "border-status-success/40 bg-status-success/8" : "border-destructive/40 bg-destructive/8"}`}>
                  <div className="px-4 py-3 border-b border-current/20">
                    <p className={`text-sm font-semibold ${undoResult.error_count === 0 ? "text-status-success" : "text-destructive"}`}>{t("Undo Result", "Rückgängig-Ergebnis")}</p>
                  </div>
                  <div className="px-4 py-3 flex items-center gap-6 text-sm">
                    <div><span className="text-xl font-bold text-status-success">{undoResult.undone_count}</span><p className="text-xs text-muted-foreground">{t("Undone", "Rückgängig")}</p></div>
                    <div><span className="text-xl font-bold text-muted-foreground">{undoResult.skipped_count}</span><p className="text-xs text-muted-foreground">{t("Skipped", "Übersprungen")}</p></div>
                    {undoResult.error_count > 0 && <div><span className="text-xl font-bold text-destructive">{undoResult.error_count}</span><p className="text-xs text-muted-foreground">{t("Errors", "Fehler")}</p></div>}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>
    </>
  )
}

function StatCard({ label, value, color = "text-foreground" }: { label: string; value: number; color?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <p className={`text-2xl font-bold tracking-tight ${color}`}>{value.toLocaleString()}</p>
      <p className="text-xs text-muted-foreground mt-1">{label}</p>
    </div>
  )
}

function InfoRow({ label, value, mono, children }: { label: string; value?: string; mono?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2">
      <span className="text-xs text-muted-foreground shrink-0 w-32">{label}</span>
      {children ?? <span className={`text-xs text-right truncate flex-1 ${mono ? "font-mono" : ""}`}>{value}</span>}
    </div>
  )
}
