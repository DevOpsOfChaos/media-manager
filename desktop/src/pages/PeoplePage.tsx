// desktop/src/pages/PeoplePage.tsx
// Visual refresh — denser person grid, 70px avatars, improved scan bar badges, all logic preserved

import { useState, useCallback, useEffect, useRef, lazy, Suspense } from "react"
import { useNavigate } from "react-router-dom"
import { useT } from "@/lib/i18n"
import { PageHeader } from "@/components/layout/PageHeader"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import {
  peopleCatalogList, peoplePersonRename, peoplePersonCreate, peoplePersonReassign,
  peoplePersonMerge, peopleScan, peopleScanStatus, peopleFaceIgnore, peopleFaceAge,
  peopleFaceFeedback, type PersonEntry, type CatalogListResponse,
} from "@/lib/tauri-bridge"
import { useProgress } from "@/lib/progress-context"
import { convertFileSrc } from "@tauri-apps/api/core"
import { open } from "@tauri-apps/plugin-dialog"
import { EmptyState } from "@/components/shared/EmptyState"
import { toast } from "@/lib/toast"
import { Users, User, Pencil, UserPlus, ArrowLeft, X, Check, ImageOff, GitMerge, MoreHorizontal, EyeOff, Zap, FolderOpen, Loader2, ScanFace } from "lucide-react"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { useFirstRunHint } from "@/lib/use-first-run-hint"

const FaceReviewSwiper = lazy(() => import("@/components/shared/FaceReviewSwiper").then(m => ({ default: m.FaceReviewSwiper })))

interface ScanResult { status?: string; backend?: string | null; total_faces?: number | null; scanned_files?: number | null; total_files?: number | null; next_action?: string | null }
interface ScanStatus { has_cache?: boolean; cached_files?: number }

function FaceThumb({ path, size = 96, alt }: { path: string; size?: number; alt?: string }) {
  const t = useT()
  const [loaded, setLoaded] = useState(false)
  const [errored, setErrored] = useState(false)
  if (errored) return <div className="flex items-center justify-center bg-muted rounded" style={{ width: size, height: size }}><ImageOff className="w-5 h-5 text-muted-foreground/40" /></div>
  return (
    <div className="relative rounded overflow-hidden" style={{ width: size, height: size }}>
      {!loaded && <div className="absolute inset-0 bg-muted animate-pulse" />}
      <img src={convertFileSrc(path) || ""} alt={alt || path.split(/[\\/]/).pop() || t("Face", "Gesicht")} className="w-full h-full object-cover" onLoad={() => setLoaded(true)} onError={() => setErrored(true)} />
    </div>
  )
}

export default function PeoplePage() {
  const t = useT()
  const navigate = useNavigate()
  const { startProgress, updateProgress, finishProgress } = useProgress()

  function friendlyPeopleError(err: unknown): string {
    const msg = String(err)
    if (msg.includes("dependencies")) return t("Could not scan for faces. Face recognition dependencies may not be installed.", "Gesichtserkennungs-Abhängigkeiten sind möglicherweise nicht installiert.")
    if (msg.includes("Permission")) return t("Cannot access source directory. Check folder permissions.", "Kein Zugriff auf das Quellverzeichnis. Ordnerberechtigungen prüfen.")
    if (msg.includes("catalog") && msg.includes("not found")) return t("Catalog file not found. Create one with the button below.", "Katalogdatei nicht gefunden. Mit dem Button unten erstellen.")
    if (msg.includes("corrupted") || msg.includes("invalid")) return t("Catalog file appears to be corrupted.", "Katalogdatei scheint beschädigt zu sein.")
    if (msg.includes("already exists")) return t("A person with that name already exists.", "Eine Person mit diesem Namen existiert bereits.")
    return String(err).split("\n")[0].slice(0, 200)
  }

  const [catalogPath, setCatalogPathState] = useState(() => localStorage.getItem("people_catalog_path") || "")
  const [enabled, setEnabled] = useState(() => localStorage.getItem("people_scan_enabled") === "true")
  const [catalog, setCatalog] = useState<CatalogListResponse | null>(null)
  const [_loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sourceDir, setSourceDirState] = useState(() => localStorage.getItem("people_scan_source") || "")
  const [scanResult, setScanResult] = useState<ScanResult | null>(null)
  const [lastScanTime, setLastScanTime] = useState<string | null>(null)
  const [scanStatus, setScanStatus] = useState<ScanStatus | null>(null)
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const [showHint, dismissHint] = useFirstRunHint("people")

  const [selectedPerson, setSelectedPerson] = useState<PersonEntry | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [editName, setEditName] = useState("")
  const [modalImage, setModalImage] = useState<string | null>(null)
  const [modalPersonId, setModalPersonId] = useState<string | null>(null)
  const [showReassign, setShowReassign] = useState(false)
  const [reassignToId, setReassignToId] = useState("")
  const [newPersonName, setNewPersonName] = useState("")
  const [showCreatePerson, setShowCreatePerson] = useState(false)
  const [createName, setCreateName] = useState("")
  const [mergeDialog, setMergeDialog] = useState<{ from: PersonEntry } | null>(null)
  const [showFaceSwiper, setShowFaceSwiper] = useState(false)

  const [peopleSearch, setPeopleSearch] = useState("")
  const [peopleSort, setPeopleSort] = useState<"name" | "faces">("name")
  const [hideEmpty, setHideEmpty] = useState(true)
  const [, setTrainingStats] = useState({ confirmations: 0, rejections: 0, total: 0 })
  const [cacheInfo, setCacheInfo] = useState<string | null>(null)
  const [ageCache, setAgeCache] = useState<Record<string, { bracket: string; confidence: number }>>({})
  const [ignoredFaces, setIgnoredFaces] = useState<string[]>([])

  const unknownFaces = (() => {
    if (!catalog) return []
    const unknown = catalog.people.find(p => p.person_id === "unknown" || p.person_id.startsWith("unknown"))
    if (!unknown) return []
    return unknown.source_paths.map(imagePath => ({ imagePath, personId: unknown.person_id }))
  })()

  const setCatalogPath = useCallback((value: string) => {
    setCatalogPathState(value); localStorage.setItem("people_catalog_path", value); setError(null)
    if (!value.trim()) { setCatalog(null); setSelectedPerson(null); setModalImage(null); setShowReassign(false) }
  }, [])

  const browseCatalogPath = useCallback(async () => {
    try {
      const selected = await open({ directory: false, multiple: false, title: t("Select people catalog", "Personen-Katalog auswählen"), filters: [{ name: "JSON", extensions: ["json"] }] })
      if (selected && typeof selected === "string") setCatalogPath(selected)
    } catch {}
  }, [setCatalogPath, t])

  const setSourceDir = useCallback((value: string) => {
    setSourceDirState(value); localStorage.setItem("people_scan_source", value); setEnabled(false)
    localStorage.setItem("people_scan_enabled", "false"); setScanResult(null); setScanStatus(null); setLastScanTime(null); setCacheInfo(null); setError(null)
  }, [])

  const browseSourceDir = useCallback(async () => {
    try { const selected = await open({ directory: true, multiple: false, title: t("Select source directory", "Quellverzeichnis auswählen") }); if (selected && typeof selected === "string") setSourceDir(selected) } catch {}
  }, [setSourceDir, t])

  const fetchAge = useCallback(async (facePath: string) => {
    if (ageCache[facePath]) return
    try { const result = await peopleFaceAge({ image_path: facePath, face_box: [0, 0, 100, 100] }); setAgeCache(prev => ({ ...prev, [facePath]: { bracket: result.age_bracket, confidence: result.confidence } })) } catch {}
  }, [ageCache])

  const loadIgnoredFaces = useCallback(async () => {
    if (!catalogPath) return
    try {
      const catalogDir = catalogPath.substring(0, catalogPath.lastIndexOf("/") !== -1 ? catalogPath.lastIndexOf("/") : catalogPath.lastIndexOf("\\"))
      if (!catalogDir) return
      const result = await peopleFaceIgnore({ action: "list", face_id: "", catalog_dir: catalogDir })
      if (result.ignored_faces) setIgnoredFaces(result.ignored_faces)
    } catch {}
  }, [catalogPath])
  useEffect(() => { loadIgnoredFaces() }, [loadIgnoredFaces])

  const toggleIgnore = async (faceId: string) => {
    if (!catalogPath) return
    const catalogDir = catalogPath.substring(0, Math.max(catalogPath.lastIndexOf("/"), catalogPath.lastIndexOf("\\")))
    if (!catalogDir) return
    const action = ignoredFaces.includes(faceId) ? "remove" : "add"
    try {
      await peopleFaceIgnore({ action, face_id: faceId, catalog_dir: catalogDir })
      if (action === "add") setIgnoredFaces(prev => [...prev, faceId]); else setIgnoredFaces(prev => prev.filter(f => f !== faceId))
    } catch (e) { setError(friendlyPeopleError(e)) }
  }

  const loadCatalog = useCallback(async () => {
    if (!catalogPath.trim()) { setCatalog(null); return }
    setLoading(true)
    try { const data = await peopleCatalogList({ catalog_path: catalogPath.trim() }); setCatalog(data) }
    catch (e) { setError(friendlyPeopleError(e)) }
    finally { setLoading(false) }
  }, [catalogPath])
  useEffect(() => { loadCatalog() }, [loadCatalog])

  useEffect(() => {
    if (!catalog || !selectedPerson) return
    const refreshedPerson = catalog.people.find(p => p.person_id === selectedPerson.person_id)
    if (!refreshedPerson) { setSelectedPerson(null); setModalImage(null); setShowReassign(false); return }
    setSelectedPerson(refreshedPerson)
  }, [catalog, selectedPerson?.person_id])

  useEffect(() => { if (selectedPerson?.source_paths[0]) fetchAge(selectedPerson.source_paths[0]) }, [selectedPerson, fetchAge])

  const handleToggle = async (checked: boolean) => {
    if (!checked) { setEnabled(false); localStorage.setItem("people_scan_enabled", "false"); if (pollingRef.current) clearInterval(pollingRef.current); return }
    const normalizedSourceDir = sourceDir.trim()
    if (!normalizedSourceDir) { setError(t("Please set a source directory first", "Bitte zuerst ein Quellverzeichnis festlegen")); setEnabled(false); localStorage.setItem("people_scan_enabled", "false"); return }
    setEnabled(true); localStorage.setItem("people_scan_enabled", "true"); localStorage.setItem("people_scan_source", normalizedSourceDir); localStorage.setItem("people_scan_catalog", catalogPath)
    setLoading(true); setError(null); setCacheInfo(null)
    startProgress(t("Scanning for faces...", "Suche nach Gesichtern..."), 100)
    try {
      const result = await peopleScan({ source_dirs: [normalizedSourceDir], catalog_path: catalogPath || undefined, incremental: true, tolerance: 0.6 })
      updateProgress(100); setScanResult(result); setLastScanTime(new Date().toLocaleTimeString())
      if (result.status === "backend_missing") { setEnabled(false); localStorage.setItem("people_scan_enabled", "false"); setError(result.next_action || t("Face recognition backend is not installed.", "Gesichtserkennungs-Backend ist nicht installiert.")); setCacheInfo(null); return }
      setCacheInfo(t("Scan cached — next scan instant for unchanged files", "Scan gecached — nächster Scan sofort"))
      const status = await peopleScanStatus({ source_dirs: [normalizedSourceDir] }); setScanStatus(status)
      if (catalogPath) void loadCatalog()
    } catch (e) { setEnabled(false); localStorage.setItem("people_scan_enabled", "false"); setError(friendlyPeopleError(e)) }
    finally { setTimeout(() => finishProgress(), 500); setLoading(false) }
  }

  const handleRename = async () => {
    if (!selectedPerson || !editName.trim()) return
    try { await peoplePersonRename({ catalog_path: catalogPath, person_id: selectedPerson.person_id, name: editName.trim() }); toast("success", t("Person renamed", "Person umbenannt")); setEditingName(false); loadCatalog() }
    catch (e) { setError(friendlyPeopleError(e)) }
  }

  const handleCreatePerson = async () => {
    if (!createName.trim()) return
    try { await peoplePersonCreate({ catalog_path: catalogPath, name: createName.trim() }); toast("success", t("Person created", "Person erstellt")); setShowCreatePerson(false); setCreateName(""); loadCatalog() }
    catch (e) { setError(friendlyPeopleError(e)) }
  }

  const handleReassign = async () => {
    if (!modalImage || !modalPersonId) return
    try {
      await peoplePersonReassign({ catalog_path: catalogPath, source_path: modalImage, face_index: 0, from_person_id: modalPersonId, to_person_id: reassignToId || undefined, to_person_name: reassignToId ? undefined : newPersonName || undefined })
      sendFeedback("confirm_match", reassignToId || "", `${modalImage}::0`); setShowReassign(false); setModalImage(null); setReassignToId(""); setNewPersonName(""); loadCatalog()
    } catch (e) { setError(friendlyPeopleError(e)) }
  }

  const sendFeedback = async (type: "confirm_match" | "reject_match", personId: string, faceId: string) => {
    if (!catalogPath) return
    const catalogDir = catalogPath.substring(0, Math.max(catalogPath.lastIndexOf("/"), catalogPath.lastIndexOf("\\")))
    if (!catalogDir) return
    try { const result = await peopleFaceFeedback({ type, person_id: personId, face_id: faceId, catalog_dir: catalogDir }); if (result.stats) setTrainingStats({ confirmations: result.stats.confirmations, rejections: result.stats.rejections, total: result.stats.total_feedback }) } catch (e) { setError(friendlyPeopleError(e)) }
  }

  const normalizedPeopleSearch = peopleSearch.trim().toLowerCase()
  const filteredPeople = catalog?.people.filter(p => {
    if (!normalizedPeopleSearch) return true
    return p.name.toLowerCase().includes(normalizedPeopleSearch) || p.aliases?.some((alias: string) => alias.toLowerCase().includes(normalizedPeopleSearch))
  }) ?? []
  const sortedPeople = [...filteredPeople].sort((a, b) => peopleSort === "faces" ? (b.face_count - a.face_count) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name))
  const displayPeople = hideEmpty ? sortedPeople.filter(p => p.face_count > 0) : sortedPeople
  const namedPeople   = displayPeople.filter(p => p.person_id !== "unknown" && !p.person_id.startsWith("unknown_"))
  const unnamedPeople = displayPeople.filter(p => p.person_id === "unknown"  || p.person_id.startsWith("unknown_"))

  const handlePersonClick = (person: PersonEntry) => navigate(`/library?person_id=${encodeURIComponent(person.person_id)}`)

  // ── Person card (70px avatar, dense) ──
  const PersonCard = ({ person }: { person: PersonEntry }) => (
    <div
      className="flex flex-col items-center gap-1.5 cursor-pointer group"
      role="button" tabIndex={0} aria-label={person.name}
      onClick={() => handlePersonClick(person)}
      onKeyDown={e => e.key === "Enter" && handlePersonClick(person)}
    >
      <div className="relative">
        <div className="w-[70px] h-[70px] rounded-full overflow-hidden bg-muted ring-2 ring-transparent group-hover:ring-primary transition-all">
          {person.source_paths?.[0] ? (
            <img src={convertFileSrc(person.source_paths[0])} alt={person.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <div className="w-full h-full flex items-center justify-center"><User className="w-6 h-6 text-muted-foreground/30" /></div>
          )}
        </div>
        <div className="absolute -top-0.5 -right-0.5 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-5 w-5 rounded-full bg-background border shadow-sm"><MoreHorizontal className="h-2.5 w-2.5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => setMergeDialog({ from: person })}>
                <GitMerge className="h-3.5 w-3.5 mr-2" />{t("Merge into...", "Zusammenführen...")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setSelectedPerson(person)}>
                <User className="h-3.5 w-3.5 mr-2" />{t("View details", "Details")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="text-center">
        <p className="text-xs font-medium truncate max-w-[80px] leading-tight">{person.name}</p>
        <p className="text-[10px] text-muted-foreground">{person.face_count} {t("photos", "Fotos")}</p>
      </div>
    </div>
  )

  // ── Grid view ──
  if (!selectedPerson) {
    return (
      <>
        <PageHeader title={t("People", "Personen")} subtitle={t("Recognized from your photo library.", "Aus deiner Fotobibliothek erkannte Personen.")}>
          <div className="flex items-center gap-2">
            <Input value={catalogPath} onChange={e => setCatalogPath(e.target.value)} placeholder="catalog.json" className="text-xs h-8 w-44 font-mono" />
            <Button onClick={browseCatalogPath} size="sm" variant="outline" className="h-8 text-xs gap-1"><FolderOpen className="h-3 w-3" />{t("Browse", "Durchsuchen")}</Button>
          </div>
          <Button onClick={loadCatalog} size="sm" variant="outline" className="h-8 text-xs" disabled={!catalogPath || _loading}>{t("Refresh", "Aktualisieren")}</Button>
          {unknownFaces.length > 0 && (
            <Button size="sm" className="h-8 text-xs gap-1.5 bg-[#20183a] border border-[#3a2860] text-[#a080f0] hover:bg-[#20183a]/80" onClick={() => setShowFaceSwiper(true)}>
              <Zap className="h-3.5 w-3.5" /> {t("Quick Review", "Schnellprüfung")} ({unknownFaces.length})
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => setShowCreatePerson(true)}>
            <UserPlus className="h-3.5 w-3.5" />{t("Add Person", "Person hinzufügen")}
          </Button>
        </PageHeader>

        <main className="flex-1 overflow-y-auto">
          <div className="p-5 space-y-4">

            {showHint && (
              <div className="rounded-lg border border-status-info/20 bg-status-info/8 px-4 py-3 text-sm flex items-center justify-between gap-3">
                <p className="text-muted-foreground">{t("Scan your photos for faces, review results, and group them by person.", "Fotos nach Gesichtern scannen, Ergebnisse prüfen und nach Person gruppieren.")}</p>
                <button onClick={dismissHint} className="text-xs text-primary hover:underline shrink-0">{t("Got it", "Verstanden")}</button>
              </div>
            )}

            {/* Scan bar */}
            <div className="rounded-lg border border-border bg-card px-4 py-3 space-y-3">
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                <div className="flex flex-1 min-w-0 items-center gap-2">
                  <ScanFace className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <Input value={sourceDir} onChange={e => setSourceDir(e.target.value)} placeholder={t("Source directory for face scan", "Quellverzeichnis für Gesichtsscan")} className="text-xs h-8" />
                  <Button type="button" variant="outline" size="sm" className="h-8 text-xs shrink-0" onClick={browseSourceDir}>{t("Browse", "Durchsuchen")}</Button>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <Switch checked={enabled} onCheckedChange={handleToggle} disabled={_loading} />
                  <span className="text-sm text-muted-foreground">{_loading ? t("Scanning...", "Scan läuft...") : enabled ? t("Scan enabled", "Scan aktiv") : t("Scan off", "Scan aus")}</span>
                </div>
              </div>
              {(scanResult || scanStatus || lastScanTime || cacheInfo) && (
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {lastScanTime && <Badge variant="outline" className="text-[10px]">{t("Last", "Letzter")}: {lastScanTime}</Badge>}
                  {scanResult?.status && scanResult.status !== "ok" && <Badge variant="destructive" className="text-[10px]">{scanResult.status}</Badge>}
                  {scanResult?.backend && <Badge variant="outline" className="text-[10px] border-status-info/30 text-status-info">{scanResult.backend}</Badge>}
                  {scanResult && <Badge variant="secondary" className="text-[10px] border-status-success/30 text-status-success">{scanResult.total_faces ?? 0} {t("faces", "Gesichter")}</Badge>}
                  {scanResult && <Badge variant="outline" className="text-[10px]">{scanResult.scanned_files ?? 0}/{scanResult.total_files ?? 0} {t("scanned", "gescannt")}</Badge>}
                  {scanStatus?.has_cache && <Badge variant="outline" className="text-[10px]">{scanStatus.cached_files ?? 0} {t("cached", "gecached")}</Badge>}
                  {cacheInfo && <span className="text-[10px] text-status-success">{cacheInfo}</span>}
                </div>
              )}
              {scanResult?.status === "backend_missing" && (
                <div role="alert" className="rounded-md border border-status-warning/30 bg-status-warning/8 px-3 py-2 text-xs text-status-warning">
                  {scanResult.next_action || t("Install a people backend before scanning for faces.", "Installiere ein Personen-Backend, bevor du nach Gesichtern scannst.")}
                </div>
              )}
            </div>

            {/* Search / sort / hide empty controls */}
            <div className="flex items-center gap-2 flex-wrap">
              <Input value={peopleSearch} onChange={e => setPeopleSearch(e.target.value)} placeholder={t("Search people...", "Personen suchen...")} className="text-xs h-8 max-w-[180px]" />
              <select value={peopleSort} onChange={e => setPeopleSort(e.target.value as "name" | "faces")} className="h-8 text-xs rounded-md border border-border bg-background px-2">
                <option value="name">{t("Sort: Name", "Sortierung: Name")}</option>
                <option value="faces">{t("Sort: Most faces", "Sortierung: Meiste Gesichter")}</option>
              </select>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none">
                <input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.target.checked)} className="h-3.5 w-3.5 rounded border-border" />
                {t("Hide empty", "Leere ausblenden")}
              </label>
              {catalog && (
                <span className="ml-auto text-[10px] text-muted-foreground">
                  {displayPeople.length} / {catalog.person_count} {t("shown", "gezeigt")}
                </span>
              )}
            </div>

            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

            {catalog ? (
              <div className="space-y-6">
                {/* Named people */}
                {namedPeople.length > 0 && (
                  <section>
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
                      {t("Named", "Benannt")} · {namedPeople.length}
                    </p>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-x-2.5 gap-y-3.5">
                      {namedPeople.map(p => <PersonCard key={p.person_id} person={p} />)}
                    </div>
                  </section>
                )}
                {/* Unnamed */}
                {unnamedPeople.length > 0 && (
                  <section>
                    <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
                      {t("Unnamed", "Unbenannt")} · {unnamedPeople.length}
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      {unnamedPeople.map(p => <PersonCard key={p.person_id} person={p} />)}
                    </div>
                  </section>
                )}
                {namedPeople.length === 0 && unnamedPeople.length === 0 && (
                  <EmptyState icon={Users} title={t("No people yet", "Noch keine Personen")} description={t("Scan photos with a catalog to recognize people.", "Fotos mit einem Katalog scannen, um Personen zu erkennen.")} action={<Button variant="outline" size="sm" onClick={() => handleToggle(true)}><UserPlus className="h-3.5 w-3.5 mr-1" />{t("Scan now", "Jetzt scannen")}</Button>} />
                )}
                {/* Add person button */}
                <button
                  onClick={() => setShowCreatePerson(true)}
                  className="flex items-center justify-center gap-2 w-full p-4 rounded-xl border-2 border-dashed border-border hover:border-primary/40 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <UserPlus className="h-4 w-4" />
                  <span className="text-sm">{t("Add Person", "Person hinzufügen")}</span>
                </button>
              </div>
            ) : (
              <EmptyState icon={FolderOpen} title={t("No catalog loaded", "Kein Katalog geladen")} description={t("Set catalog path and start a scan.", "Katalog-Pfad festlegen und Scan starten.")} />
            )}
          </div>
        </main>

        {/* Dialogs */}
        <Dialog open={showCreatePerson} onOpenChange={setShowCreatePerson}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>{t("Add Person", "Person hinzufügen")}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <Input value={createName} onChange={e => setCreateName(e.target.value)} placeholder={t("Person name", "Name der Person")} autoFocus onKeyDown={e => e.key === "Enter" && handleCreatePerson()} />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setShowCreatePerson(false)}>{t("Cancel", "Abbrechen")}</Button>
                <Button size="sm" onClick={handleCreatePerson} disabled={!createName.trim()}>{t("Create", "Erstellen")}</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {showFaceSwiper && (
          <Suspense fallback={<div className="fixed inset-0 z-50 bg-background/80 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>}>
            <FaceReviewSwiper faces={unknownFaces} catalogPath={catalogPath} onClose={() => { setShowFaceSwiper(false); loadCatalog() }} />
          </Suspense>
        )}

        {mergeDialog && (
          <Dialog open onOpenChange={() => setMergeDialog(null)}>
            <DialogContent className="max-w-sm">
              <DialogHeader>
                <DialogTitle>{t("Merge Person", "Person zusammenführen")}</DialogTitle>
                <DialogDescription>{t(`Merge "${mergeDialog.from.name}" into another person.`, `"${mergeDialog.from.name}" mit einer anderen Person zusammenführen.`)}</DialogDescription>
              </DialogHeader>
              <div className="space-y-0.5 max-h-60 overflow-y-auto">
                {catalog?.people.filter(p => p.person_id !== mergeDialog.from.person_id).map(p => (
                  <button key={p.person_id} className="w-full text-left px-3 py-2 rounded-lg hover:bg-muted transition-colors flex items-center gap-2"
                    onClick={async () => {
                      try { await peoplePersonMerge({ catalog_path: catalogPath, from_person_id: mergeDialog.from.person_id, to_person_id: p.person_id }); setMergeDialog(null); toast("success", t("People merged", "Personen zusammengeführt")); void loadCatalog() }
                      catch (e) { setError(friendlyPeopleError(e)) }
                    }}>
                    <Users className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="text-sm flex-1">{p.name}</span>
                    <Badge variant="outline" className="text-xs">{p.face_count}</Badge>
                  </button>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        )}
      </>
    )
  }

  // ── Person Detail View ──
  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <PageHeader title={selectedPerson.name} subtitle={t(`${selectedPerson.face_count} faces recognized`, `${selectedPerson.face_count} Gesichter erkannt`)}>
        <Button variant="ghost" size="sm" className="h-8 text-xs gap-1.5" onClick={() => setSelectedPerson(null)}>
          <ArrowLeft className="h-3 w-3" />{t("Back", "Zurück")}
        </Button>
        {editingName ? (
          <div className="flex items-center gap-2">
            <Input value={editName} onChange={e => setEditName(e.target.value)} className="text-sm h-8 w-52" autoFocus onKeyDown={e => { if (e.key === "Enter") handleRename(); if (e.key === "Escape") setEditingName(false) }} />
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={handleRename}><Check className="h-3.5 w-3.5" /></Button>
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => setEditingName(false)}><X className="h-3.5 w-3.5" /></Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => { setEditName(selectedPerson.name); setEditingName(true) }}><Pencil className="h-3.5 w-3.5" /></Button>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-5">
        {selectedPerson.source_paths.length > 0 && (() => {
          const ageEntry = ageCache[selectedPerson.source_paths[0]]
          if (!ageEntry?.bracket || ageEntry.bracket === "unknown") return null
          return <Badge variant="outline" className="text-xs mb-4">{t("Est. age:", "Geschätztes Alter:")} {ageEntry.bracket}</Badge>
        })()}

        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5">
          {selectedPerson.source_paths.filter(p => !ignoredFaces.includes(`${p}::0`)).map((path, i) => (
            <div key={i} className="cursor-pointer rounded overflow-hidden hover:ring-2 hover:ring-primary transition-all relative group"
              role="button" tabIndex={0}
              onClick={() => { setModalImage(path); setModalPersonId(selectedPerson.person_id); fetchAge(path) }}
              onKeyDown={e => e.key === "Enter" && (setModalImage(path), setModalPersonId(selectedPerson.person_id), fetchAge(path))}>
              <FaceThumb path={path} size={150} alt={selectedPerson.name} />
              <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px] bg-background/80" onClick={() => toggleIgnore(`${path}::0`)}>
                  {ignoredFaces.includes(`${path}::0`) ? t("Un-ignore", "Nicht ignorieren") : t("Ignore", "Ignorieren")}
                </Button>
              </div>
            </div>
          ))}
          {selectedPerson.source_paths.filter(p => ignoredFaces.includes(`${p}::0`)).length > 0 && (
            <p className="col-span-full text-xs text-muted-foreground">
              {t("Hidden:", "Ausgeblendet:")} {selectedPerson.source_paths.filter(p => ignoredFaces.includes(`${p}::0`)).length} {t("ignored faces", "ignorierte Gesichter")}
            </p>
          )}
          {selectedPerson.source_paths.length === 0 && (
            <div className="col-span-full py-16 text-center text-muted-foreground">
              <ImageOff className="w-8 w-8 mx-auto mb-3 opacity-30" />
              <p className="text-sm">{t("No images for this person yet.", "Noch keine Bilder für diese Person.")}</p>
            </div>
          )}
        </div>
      </div>

      <Dialog open={!!modalImage} onOpenChange={o => { if (!o) { setModalImage(null); setShowReassign(false) } }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle className="text-sm">{modalImage?.split(/[\\/]/).pop()}</DialogTitle></DialogHeader>
          {modalImage && (
            <div className="space-y-4">
              <img src={convertFileSrc(modalImage) || ""} alt={modalImage?.split(/[\\/]/).pop() || t("Person image", "Personenbild")} className="w-full max-h-[60vh] object-contain rounded" />
              {!showReassign ? (
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-muted-foreground">{t("Person:", "Person:")} {selectedPerson?.name}</span>
                    {modalImage && ageCache[modalImage]?.bracket && ageCache[modalImage]?.bracket !== "unknown" && <Badge variant="outline" className="text-xs">{ageCache[modalImage].bracket}</Badge>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={() => modalImage && toggleIgnore(`${modalImage}::0`)}>
                      <EyeOff className="h-3.5 w-3.5 mr-1" />{ignoredFaces.includes(`${modalImage}::0`) ? t("Un-ignore", "Nicht ignorieren") : t("Ignore", "Ignorieren")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setShowReassign(true)}>{t("Not this person?", "Nicht diese Person?")}</Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 p-3 border border-status-warning/30 rounded-lg bg-status-warning/8">
                  <p className="text-sm font-medium">{t("Reassign this face", "Gesicht neu zuweisen")}</p>
                  <select value={reassignToId} onChange={e => setReassignToId(e.target.value)} className="w-full text-xs rounded-md border border-border bg-background px-2 py-1.5">
                    <option value="">{t("-- Create new person --", "-- Neue Person erstellen --")}</option>
                    {catalog?.people.filter(p => p.person_id !== selectedPerson?.person_id).map(p => <option key={p.person_id} value={p.person_id}>{p.name} ({p.face_count})</option>)}
                  </select>
                  {!reassignToId && <Input value={newPersonName} onChange={e => setNewPersonName(e.target.value)} placeholder={t("New person name", "Neuer Personenname")} className="text-xs" />}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setShowReassign(false)}>{t("Cancel", "Abbrechen")}</Button>
                    <Button size="sm" onClick={handleReassign} disabled={!reassignToId && !newPersonName.trim()}>{reassignToId ? t("Reassign", "Neu zuweisen") : t("Create & Reassign", "Erstellen & Zuweisen")}</Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
