// desktop/src/pages/HistoryPage.tsx
// Visual refresh — card-style rows, pill mode toggle, tighter stat row, all logic preserved

import { useCallback, useEffect, useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { userFriendlyError, type FriendlyError } from "@/lib/error-utils"
import { toast } from "@/lib/toast"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { historyList, undoApply, type HistoryListPayload, type HistoryRunEntry } from "@/lib/tauri-bridge"
import { EmptyState } from "@/components/shared/EmptyState"
import { Clock, SearchX, RotateCcw, List, GitBranch, ChevronRight } from "lucide-react"

function groupRunsByDay(runs: HistoryRunEntry[]): { day: string; runs: HistoryRunEntry[] }[] {
  const map = new Map<string, HistoryRunEntry[]>()
  for (const run of runs) {
    const day = run.created_at_utc ? run.created_at_utc.slice(0, 10) : "unknown"
    if (!map.has(day)) map.set(day, [])
    map.get(day)!.push(run)
  }
  return [...map.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, dayRuns]) => ({ day, runs: dayRuns }))
}

export default function HistoryPage() {
  const t = useT()
  const navigate = useNavigate()
  const [data, setData] = useState<HistoryListPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<FriendlyError | null>(null)
  const [filter, setFilter] = useState("")
  const [filterCommand, setFilterCommand] = useState<string>("all")
  const [filterMode, setFilterMode] = useState<string>("all")
  const [viewMode, setViewMode] = useState<"list" | "timeline">("list")
  const [selectedRuns, setSelectedRuns] = useState<Set<string>>(new Set())
  const [bulkUndoing, setBulkUndoing] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try { const result = await historyList(); setData(result) }
    catch (err) { setError(userFriendlyError(err)) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const handleBulkUndo = useCallback(async () => {
    if (selectedRuns.size === 0) return
    setBulkUndoing(true)
    try {
      for (const runId of selectedRuns) await undoApply(runId)
      toast("success", t(`Undone ${selectedRuns.size} operations`, `${selectedRuns.size} Operationen rückgängig`))
      setSelectedRuns(new Set())
      await load()
    } catch { toast("error", t("Bulk undo failed", "Massen-Rückgängig fehlgeschlagen")) }
    finally { setBulkUndoing(false) }
  }, [selectedRuns, t, load])

  const toggleSelectRun = useCallback((runId: string) => {
    setSelectedRuns(prev => { const next = new Set(prev); next.has(runId) ? next.delete(runId) : next.add(runId); return next })
  }, [])

  const availableCommands = useMemo(() => {
    if (!data?.runs) return []
    return Array.from(new Set(data.runs.map(r => r.command).filter(Boolean))).sort()
  }, [data])

  const stats = useMemo(() => {
    if (!data?.runs) return null
    return {
      total: data.runs.length,
      valid: data.runs.filter(r => r.valid).length,
      previews: data.runs.filter(r => r.mode === "preview").length,
      applies: data.runs.filter(r => r.mode === "apply").length,
    }
  }, [data])

  const filteredRuns = useMemo(() => {
    if (!data) return []
    let runs = data.runs
    const q = filter.trim().toLowerCase()
    if (q) runs = runs.filter(r => r.run_id.toLowerCase().includes(q) || (r.command ?? "").toLowerCase().includes(q) || (r.mode ?? "").toLowerCase().includes(q))
    return runs.filter(r => {
      if (filterCommand !== "all" && r.command !== filterCommand) return false
      if (filterMode !== "all" && r.mode !== filterMode) return false
      return true
    })
  }, [data, filter, filterCommand, filterMode])

  return (
    <>
      <PageHeader title={t("History", "Verlauf")} subtitle={data ? t(`${data.runs.length} operations`, `${data.runs.length} Operationen`) : undefined}>
        {selectedRuns.size > 0 && (
          <Button variant="destructive" size="sm" className="h-8 text-xs gap-1.5" onClick={handleBulkUndo} disabled={bulkUndoing}>
            <RotateCcw className="h-3 w-3" />
            {bulkUndoing ? t("Undoing...", "Rückgängig...") : t(`Undo (${selectedRuns.size})`, `Rückgängig (${selectedRuns.size})`)}
          </Button>
        )}
        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={load} disabled={loading}>
          {loading ? t("Loading...", "Lädt...") : t("Refresh", "Aktualisieren")}
        </Button>
      </PageHeader>

      {/* Toolbar */}
      <div className="border-b border-border px-5 py-2 flex flex-wrap items-center gap-2 bg-background/50">
        <Input value={filter} onChange={e => setFilter(e.target.value)} placeholder={t("Filter runs...", "Durchläufe filtern...")} className="h-7 text-xs w-44" />
        <select value={filterCommand} onChange={e => setFilterCommand(e.target.value)} className="h-7 text-xs rounded-md border border-border bg-background px-2 text-foreground">
          <option value="all">{t("All commands", "Alle Befehle")}</option>
          {availableCommands.map(cmd => <option key={cmd} value={cmd || ""}>{cmd}</option>)}
        </select>
        <select value={filterMode} onChange={e => setFilterMode(e.target.value)} className="h-7 text-xs rounded-md border border-border bg-background px-2 text-foreground">
          <option value="all">{t("All modes", "Alle Modi")}</option>
          <option value="apply">{t("Apply", "Anwenden")}</option>
          <option value="preview">{t("Preview", "Vorschau")}</option>
        </select>
        {/* Pill toggle */}
        <div className="flex items-center bg-card border border-border rounded-lg p-0.5 gap-0.5">
          <button
            onClick={() => setViewMode("list")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors ${viewMode === "list" ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground hover:text-foreground"}`}
          >
            <List className="h-3 w-3" />{t("List", "Liste")}
          </button>
          <button
            onClick={() => setViewMode("timeline")}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-colors ${viewMode === "timeline" ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground hover:text-foreground"}`}
          >
            <GitBranch className="h-3 w-3" />{t("Timeline", "Zeitleiste")}
          </button>
        </div>
        {stats && (
          <div className="flex items-center gap-3 ml-auto text-xs text-muted-foreground">
            <span>{stats.total} {t("total", "gesamt")}</span>
            <span className="text-status-success">{stats.applies} {t("applied", "angewendet")}</span>
            <span className="text-muted-foreground/50">{stats.previews} {t("preview", "Vorschau")}</span>
            <span className="text-primary">{filteredRuns.length} {t("shown", "gezeigt")}</span>
          </div>
        )}
      </div>

      <main className="flex-1 overflow-y-auto">
        <div className="p-5 space-y-2">

          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive space-y-2">
              <p>{error.message}</p>
              <Button variant="outline" size="sm" onClick={load}>{t("Retry", "Wiederholen")}</Button>
            </div>
          )}

          {loading && !data && (
            <div className="flex items-center justify-center py-16 gap-3 text-muted-foreground">
              <div className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <span className="text-sm">{t("Loading history...", "Lade Verlauf...")}</span>
            </div>
          )}

          {data?.runs.length === 0 && (
            <EmptyState icon={Clock} title={t("No runs found", "Keine Durchläufe gefunden")}
              description={t("Run an organize, rename, or duplicates command first.", "Führe zuerst einen Befehl aus.")} />
          )}

          {filteredRuns.length === 0 && (data?.runs.length ?? 0) > 0 && (
            <EmptyState icon={SearchX} title={t("No matching runs", "Keine passenden Durchläufe")}
              description={t("Try a different filter.", "Anderen Filter versuchen.")} />
          )}

          {viewMode === "list" && filteredRuns.map(run => (
            <RunRow key={run.run_id} run={run} onClick={() => navigate(`/history/${run.run_id}`)} selected={selectedRuns.has(run.run_id)} onToggleSelect={() => toggleSelectRun(run.run_id)} />
          ))}

          {viewMode === "timeline" && (
            <div className="relative pl-7">
              <div className="absolute left-3.5 top-2 bottom-2 w-px bg-border" />
              {groupRunsByDay(filteredRuns).map(({ day, runs }) => (
                <div key={day} className="mb-5">
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2 -ml-7 pl-0">
                    {day === "unknown" ? t("Unknown date", "Unbekanntes Datum") : new Date(day).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
                  </p>
                  {runs.map((run) => (
                    <div key={run.run_id} className="relative mb-3">
                      <div className={`absolute -left-7 top-1.5 h-3 w-3 rounded-full border-2 border-background ${run.valid ? run.mode === "apply" ? "bg-status-success" : "bg-status-info" : "bg-destructive"}`} />
                      <button
                        onClick={() => navigate(`/history/${run.run_id}`)}
                        className="w-full text-left rounded-lg border border-border bg-card px-3.5 py-2.5 hover:border-primary/30 transition-colors"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium">{run.command || t("Unknown", "Unbekannt")}</span>
                          <ModeBadge mode={run.mode} />
                          {run.action_count > 0 && <span className="text-xs text-muted-foreground">{run.action_count} {t("actions", "Aktionen")}</span>}
                          <span className="text-xs text-muted-foreground ml-auto">{run.created_at_utc ? new Date(run.created_at_utc).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "—"}</span>
                        </div>
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  )
}

function RunRow({ run, onClick, selected, onToggleSelect }: { run: HistoryRunEntry; onClick: () => void; selected?: boolean; onToggleSelect?: () => void }) {
  const t = useT()
  return (
    <div
      className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors cursor-pointer hover:border-primary/30 ${selected ? "border-primary/40 bg-primary/5" : "border-border bg-card"}`}
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === "Enter" && onClick()}
    >
      <input type="checkbox" checked={selected ?? false}
        onChange={e => { e.stopPropagation(); onToggleSelect?.() }}
        onClick={e => e.stopPropagation()}
        className="h-3.5 w-3.5 shrink-0 rounded border-border cursor-pointer"
      />
      <div className={`h-2 w-2 rounded-full shrink-0 ${run.valid ? run.exit_code === 0 ? "bg-status-success" : "bg-status-warning" : "bg-destructive"}`} />
      <div className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center shrink-0">
        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-foreground">{run.command ?? t("unknown", "unbekannt")}</span>
          <ModeBadge mode={run.mode} />
          {run.action_count > 0 && <span className="text-xs text-muted-foreground">{run.action_count} {t("actions", "Aktionen")}</span>}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
          <span className="font-mono text-[10px]">{run.run_id}</span>
          {run.created_at_utc && <><span>·</span><span>{run.created_at_utc.slice(0, 10)}</span></>}
          {run.status && <><span>·</span><span>{run.status}</span></>}
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-xs text-muted-foreground">{run.exit_code !== null && run.exit_code !== undefined ? `exit ${run.exit_code}` : "—"}</span>
        <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/40" />
      </div>
    </div>
  )
}

function ModeBadge({ mode }: { mode?: string | null }) {
  const t = useT()
  if (!mode) return null
  const isApply = mode === "apply"
  return (
    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${isApply ? "bg-status-success/12 text-status-success" : "bg-muted text-muted-foreground"}`}>
      {isApply ? t("Applied", "Angewendet") : t("Preview", "Vorschau")}
    </span>
  )
}
