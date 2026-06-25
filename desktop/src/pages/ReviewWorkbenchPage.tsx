import { useEffect, useMemo, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { convertFileSrc } from "@tauri-apps/api/core"
import { appLocalDataDir, join } from "@tauri-apps/api/path"
import { PageHeader } from "@/components/layout/PageHeader"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { EmptyState } from "@/components/shared/EmptyState"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Check, EyeOff, Trash2, Loader2, FileSearch, AlertTriangle, CheckCircle2 } from "lucide-react"
import type { ReviewSourceKind } from "@/types"
import { useReviewStore } from "@/stores/review-store"
import { reviewApplyDecisions } from "@/lib/tauri-bridge"
import { userFriendlyError } from "@/lib/error-utils"

export default function ReviewWorkbenchPage() {
  const t = useT()
  const navigate = useNavigate()
  const [, setSearchParams] = useSearchParams()
  const {
    groups, activeSourceKind, setActiveSourceKind,
    selectedGroupId, selectGroup,
    filterText, setFilterText, setDraftDecision, markReviewed,
    reset, sessionPath, setSessionPath,
  } = useReviewStore()

  const [applyDialogOpen, setApplyDialogOpen] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [applyResult, setApplyResult] = useState<{ removed: number; errors: string[] } | null>(null)
  const [appliedRemovalPaths, setAppliedRemovalPaths] = useState<Set<string>>(new Set())

  // Initialize session
  useEffect(() => {
    if (groups.length === 0 || !activeSourceKind || sessionPath) return
    ;(async () => {
      const dir = await join(await appLocalDataDir(), "review_sessions")
      const sp = await join(dir, `${activeSourceKind}.json`)
      setSessionPath(sp)
    })()
  }, [activeSourceKind, groups.length])

  const handleSourceSelect = (kind: ReviewSourceKind | null) => {
    const next = activeSourceKind === kind ? null : kind
    setActiveSourceKind(next)
    if (next) setSearchParams({ source: next })
    else setSearchParams({})
  }

  const allCandidates = useMemo(() => groups.flatMap(g => g.candidates.map(c => ({ ...c, source_kind: g.source_kind }))), [groups])
  const pendingRemoveCandidates = useMemo(
    () => allCandidates.filter(c => c.draft_decision === "remove_later" && !appliedRemovalPaths.has(c.path)),
    [allCandidates, appliedRemovalPaths],
  )
  const keepDecisions = useMemo(
    () => allCandidates
      .filter(c => c.draft_decision === "keep_reference" || c.draft_decision === "ignore")
      .map(c => ({ path: c.path, decision: c.draft_decision })),
    [allCandidates],
  )

  // Count decisions
  const stats = groups.reduce((acc, g) => {
    g.candidates.forEach(c => {
      if (c.draft_decision === "keep_reference") acc.keep++
      else if (c.draft_decision === "remove_later") {
        if (appliedRemovalPaths.has(c.path)) acc.removed++
        else acc.remove++
      }
      else if (c.draft_decision === "ignore") acc.ignore++
      if (c.role === "reviewed") acc.reviewed++
    })
    return acc
  }, { keep: 0, remove: 0, removed: 0, ignore: 0, reviewed: 0, total: groups.reduce((s, g) => s + g.candidates.length, 0) })

  // Apply decisions
  const handleApply = async () => {
    setApplyError(null)
    setApplyResult(null)
    if (!sessionPath) {
      setApplyError(t("Review session is not ready yet. Wait a moment and try again.", "Die Prüfsitzung ist noch nicht bereit. Warte kurz und versuche es erneut."))
      return
    }

    const toRemove = pendingRemoveCandidates.map(c => c.path)
    if (toRemove.length === 0) {
      setApplyError(t("No pending removals to apply.", "Keine ausstehenden Entfernungen zum Anwenden."))
      return
    }

    setApplying(true)
    try {
      const result = await reviewApplyDecisions({
        sessionPath,
        toKeep: keepDecisions,
        toRemove,
      })
      setApplyResult({ removed: result.removed, errors: result.errors ?? [] })
      if (!result.errors?.length && result.removed === toRemove.length) {
        setAppliedRemovalPaths(prev => new Set([...prev, ...toRemove]))
        setApplyDialogOpen(false)
      } else {
        setApplyError(t("Review apply finished with issues. Check the result before running it again.", "Anwenden der Prüfentscheidungen wurde mit Problemen beendet. Prüfe das Ergebnis vor einem erneuten Lauf."))
      }
    } catch (e) {
      setApplyError(userFriendlyError(e).message)
    } finally {
      setApplying(false)
    }
  }

  return (
    <>
      <PageHeader title={t("Review Workbench", "Prüf-Workbench")}>
        {groups.length > 0 && (
          <div className="flex gap-2">
            <Badge variant="outline">{stats.total} {t("total", "gesamt")}</Badge>
            <Badge className="bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-200">{stats.keep} {t("keep", "behalten")}</Badge>
            <Badge className="bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-200">{stats.remove} {t("remove", "entfernen")}</Badge>
            {stats.removed > 0 && <Badge variant="secondary">{stats.removed} {t("removed", "entfernt")}</Badge>}
            <Badge variant="outline">{stats.reviewed} {t("reviewed", "geprüft")}</Badge>
            {stats.remove > 0 && (
              <Button size="sm" variant="destructive" onClick={() => { setApplyError(null); setApplyResult(null); setApplyDialogOpen(true) }}>
                <Trash2 className="h-3 w-3 mr-1" />{t("Apply", "Anwenden")} ({stats.remove})
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={reset}>{t("Reset", "Zurücksetzen")}</Button>
          </div>
        )}
      </PageHeader>

      <main className="flex flex-1 gap-4 p-6">
        <div className="flex-1 max-w-5xl space-y-4">
          {/* Source selector */}
          <div className="flex gap-2 flex-wrap">
            <Button variant={activeSourceKind === "exact_duplicates" ? "default" : "outline"} size="sm" onClick={() => handleSourceSelect("exact_duplicates")}>
              {t("Exact duplicates", "Exakte Duplikate")}
            </Button>
            <Button variant={activeSourceKind === "similar_images" ? "default" : "outline"} size="sm" onClick={() => handleSourceSelect("similar_images")}>
              {t("Similar images", "Ähnliche Bilder")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate("/duplicates")}>
              {t("Run new scan", "Neuer Scan")}
            </Button>
            <Input value={filterText} onChange={e => setFilterText(e.target.value)}
              placeholder={t("Filter by path...", "Nach Pfad filtern...")}
              className="text-xs h-8 w-48 ml-auto" />
          </div>

          {/* No data */}
          {groups.length === 0 && (
            <EmptyState
              icon={FileSearch}
              title={t("No review data", "Keine Prüfdaten")}
              description={t("Run a duplicate scan first. Results appear here for review.", "Führe erst einen Duplikatscan durch. Ergebnisse erscheinen hier zur Prüfung.")}
              action={<Button size="sm" variant="outline" onClick={() => navigate("/duplicates")}>{t("Go to Duplicates", "Zu Duplikaten")}</Button>}
            />
          )}

          {applyError && (
            <div role="alert" className="flex items-start gap-2 rounded-md border border-red-300/70 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-800/60 dark:bg-red-950/20 dark:text-red-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{applyError}</span>
            </div>
          )}

          {applyResult && !applyError && (
            <div className="flex items-start gap-2 rounded-md border border-green-300/70 bg-green-50 px-3 py-2 text-sm text-green-900 dark:border-green-800/60 dark:bg-green-950/20 dark:text-green-100">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t(`${applyResult.removed} files moved to trash.`, `${applyResult.removed} Dateien in den Papierkorb verschoben.`)}</span>
            </div>
          )}

          {/* Candidate list */}
          {groups.filter(g => {
            if (activeSourceKind && g.source_kind !== activeSourceKind) return false
            if (!filterText.trim()) return true
            return g.candidates.some(c => c.path.toLowerCase().includes(filterText.toLowerCase()))
          }).slice(0, 100).map(group => (
            <Card key={group.id} className="overflow-hidden">
              <button onClick={() => selectGroup(selectedGroupId === group.id ? null : group.id)}
                className="w-full flex items-center gap-3 p-3 text-left hover:bg-muted/30">
                <span>{selectedGroupId === group.id ? "▾" : "▸"}</span>
                <span className="font-mono text-xs truncate flex-1">{group.label}</span>
                <Badge variant="secondary" className="text-xs">{group.candidates.length}</Badge>
              </button>
              {selectedGroupId === group.id && (
                <div className="border-t p-2 space-y-1 bg-muted/10">
                  {group.candidates.map(c => (
                    <div key={c.id} className={`flex items-center gap-2 p-1.5 rounded ${c.role === "reviewed" ? "opacity-60" : ""}`}>
                      {/* Thumbnail */}
                      <div className="w-12 h-12 rounded bg-muted overflow-hidden shrink-0">
                        <img
                          src={convertFileSrc(c.path)}
                          className="w-full h-full object-cover"
                          width="48" height="48" loading="lazy" decoding="async"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = "none"
                            if ((e.target as HTMLImageElement).parentElement) {
                              (e.target as HTMLImageElement).parentElement!.classList.add("fallback-icon")
                            }
                          }}
                        />
                      </div>
                      {/* Path */}
                      <span className="text-[11px] font-mono truncate flex-1" title={c.path}>
                        {c.path.split(/[\\/]/).pop()}
                      </span>
                      {/* Distance */}
                      {c.distance != null && (
                        <Badge variant="secondary" className="text-xs shrink-0">d={c.distance}</Badge>
                      )}
                      {appliedRemovalPaths.has(c.path) && (
                        <Badge variant="secondary" className="text-xs shrink-0">{t("removed", "entfernt")}</Badge>
                      )}
                      {/* Decision buttons */}
                      <div className="flex gap-0.5 shrink-0">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant={c.draft_decision === "keep_reference" ? "default" : "ghost"}
                              size="icon" className="h-7 w-7" onClick={() => { setDraftDecision(c.id, "keep_reference"); markReviewed(c.id) }}>
                              <Check className="h-3 w-3" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("Keep", "Behalten")}</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant={c.draft_decision === "remove_later" ? "destructive" : "ghost"}
                              size="icon" className="h-7 w-7" disabled={appliedRemovalPaths.has(c.path)} onClick={() => { setDraftDecision(c.id, "remove_later"); markReviewed(c.id) }}>
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("Remove", "Entfernen")}</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button variant={c.draft_decision === "ignore" ? "secondary" : "ghost"}
                              size="icon" className="h-7 w-7" onClick={() => { setDraftDecision(c.id, "ignore"); markReviewed(c.id) }}>
                              <EyeOff className="h-3 w-3" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{t("Ignore", "Ignorieren")}</TooltipContent>
                        </Tooltip>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ))}

          {/* Apply confirmation dialog */}
          <Dialog open={applyDialogOpen} onOpenChange={setApplyDialogOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("Apply review decisions?", "Prüfentscheidungen anwenden?")}</DialogTitle>
                <DialogDescription>
                  {t("This will move files marked for removal to the trash. This action can be undone from the History page.", "Dies verschiebt zum Entfernen markierte Dateien in den Papierkorb. Die Aktion kann über die Verlaufsseite rückgängig gemacht werden.")}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 text-sm">
                {!sessionPath && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-100">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{t("Session path is still being prepared. Applying is blocked until it exists.", "Der Sitzungspfad wird noch vorbereitet. Anwenden ist blockiert, bis er existiert.")}</span>
                  </div>
                )}
                <p>✅ {stats.keep} {t("files kept", "Dateien behalten")}</p>
                <p className="text-red-500 dark:text-red-400">🗑️ {stats.remove} {t("files to remove", "Dateien zum Entfernen")}</p>
                <p className="text-muted-foreground">👁️ {stats.ignore} {t("files ignored", "Dateien ignoriert")}</p>
                {applyError && (
                  <p role="alert" className="rounded-md border border-red-300/70 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-800/60 dark:bg-red-950/20 dark:text-red-100">{applyError}</p>
                )}
                {applyResult?.errors.length ? (
                  <div className="rounded-md border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/20 dark:text-amber-100">
                    <p className="font-medium">{t("Backend reported issues:", "Backend meldet Probleme:")}</p>
                    {applyResult.errors.slice(0, 3).map((item, index) => <p key={index} className="mt-1 break-all">{item}</p>)}
                  </div>
                ) : null}
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setApplyDialogOpen(false)} disabled={applying}>{t("Cancel", "Abbrechen")}</Button>
                <Button variant="destructive" size="sm" onClick={handleApply} disabled={applying || !sessionPath || pendingRemoveCandidates.length === 0}>
                  {applying ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Trash2 className="h-3 w-3 mr-1" />}
                  {t("Remove files", "Dateien entfernen")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </main>
    </>
  )
}
