import { useEffect } from "react"
import { convertFileSrc } from "@tauri-apps/api/core"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { TagInput } from "@/components/shared/TagInput"
import { TagCloud } from "@/components/shared/TagCloud"
import { PickRejectBar, type FlagState } from "@/components/shared/PickRejectBar"
import { MetadataScoreBadge } from "@/components/shared/MetadataScoreBadge"
import { HealthIndicator } from "@/components/shared/HealthIndicator"
import { ExtensionMismatchWarning } from "@/components/shared/ExtensionMismatchWarning"
import type { EnrichedFile, MagicDetectResult } from "@/lib/tauri-bridge"
import { MapPin, Pencil, X } from "lucide-react"

type DetailFile = {
  path: string
  name: string
  suffix: string
  size: number
  relative: string
  category?: string
}

type QuickRenameState = {
  path: string
  name: string
} | null

export function LibraryDetailPanel({
  actionLoading,
  enrichedData,
  fileFlags,
  fileTags,
  formatSize,
  healthScore,
  isAudioFile,
  isVideoFile,
  magicResult,
  metadataScore,
  onClose,
  onQuickRenameChange,
  onSelectAutoTag,
  onSetFlag,
  onSubmitQuickRename,
  onUpdateTags,
  quickRename,
  selectedFile,
  t,
}: {
  actionLoading: string | null
  enrichedData: EnrichedFile | null
  fileFlags: Record<string, FlagState | undefined>
  fileTags: Record<string, string[] | undefined>
  formatSize: (bytes: number) => string
  healthScore: { score: number; issues: number }
  isAudioFile: (suffix: string) => boolean
  isVideoFile: (suffix: string) => boolean
  magicResult: MagicDetectResult | null
  metadataScore: { score: number; grade: string }
  onClose: () => void
  onQuickRenameChange: (value: QuickRenameState) => void
  onSelectAutoTag: (tag: string) => void
  onSetFlag: (path: string, state: FlagState) => void
  onSubmitQuickRename: (path: string, name: string, originalName?: string) => Promise<void>
  onUpdateTags: (path: string, tags: string[]) => void
  quickRename: QuickRenameState
  selectedFile: DetailFile
  t: (en: string, de: string) => string
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const openMap = () => {
    if (!enrichedData?.gps) return
    const lat = String(enrichedData.gps.lat).replace(/deg|'|"/g, "").trim()
    const lon = String(enrichedData.gps.lon).replace(/deg|'|"/g, "").trim()
    window.open(`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}&zoom=15`, "_blank")
  }

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-80 overflow-y-auto border-l bg-background p-4 shadow-lg space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">{t("File details", "Datei-Details")}</h3>
        <button
          onClick={onClose}
          className="h-6 w-6 flex items-center justify-center rounded hover:bg-muted"
          aria-label={t("Close", "Schließen")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-4">
        <MetadataScoreBadge score={metadataScore.score} grade={metadataScore.grade} />
        <HealthIndicator score={healthScore.score} issues={healthScore.issues} />
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <span className="text-muted-foreground">{t("Name", "Name")}</span>
        <span className="truncate">{selectedFile.name}</span>
        <span className="text-muted-foreground">{t("Type", "Typ")}</span>
        <span className="flex items-center gap-1 truncate">
          {selectedFile.category || selectedFile.suffix}
          {magicResult?.mismatch && (
            <ExtensionMismatchWarning
              extension={magicResult.extension || selectedFile.suffix}
              detectedType={magicResult.mime_type || magicResult.description || "unknown"}
            />
          )}
        </span>
        <span className="text-muted-foreground">{t("Size", "Größe")}</span>
        <span>{formatSize(selectedFile.size)}</span>
        <span className="text-muted-foreground">{t("Path", "Pfad")}</span>
        <span className="truncate text-xs" title={selectedFile.path}>{selectedFile.relative}</span>
      </div>

      {[".cr2", ".cr3", ".nef", ".arw", ".dng"].includes(selectedFile.suffix) && (
        <Badge variant="secondary" className="text-xs">RAW</Badge>
      )}

      {isVideoFile(selectedFile.suffix) && (
        <div className="mt-3">
          <video
            src={convertFileSrc(selectedFile.path)}
            controls
            className="w-full max-h-64 rounded"
            preload="metadata"
          />
        </div>
      )}

      {isAudioFile(selectedFile.suffix) && (
        <audio src={convertFileSrc(selectedFile.path)} controls className="w-full mt-2" />
      )}

      {enrichedData?.exif?.megapixels != null && (enrichedData.exif.megapixels as number) > 6 && (
        <p className="text-xs text-amber-500 mt-1">
          {t("High resolution image - may take longer to load", "Hochaufloesendes Bild - Laden kann laenger dauern")}
        </p>
      )}

      {enrichedData?.exif && Object.keys(enrichedData.exif).length > 0 && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs font-semibold">{t("EXIF", "EXIF")}</span>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs mt-1">
            {enrichedData.exif.camera && <><span className="text-muted-foreground">{t("Camera", "Kamera")}</span><span className="truncate">{String(enrichedData.exif.camera)}</span></>}
            {enrichedData.exif.lens && <><span className="text-muted-foreground">{t("Lens", "Objektiv")}</span><span className="truncate">{String(enrichedData.exif.lens)}</span></>}
            {enrichedData.exif.iso != null && <><span className="text-muted-foreground">ISO</span><span>{String(enrichedData.exif.iso)}</span></>}
            {enrichedData.exif.aperture && <><span className="text-muted-foreground">{t("Aperture", "Blende")}</span><span>f/{String(enrichedData.exif.aperture)}</span></>}
            {enrichedData.exif.shutter && <><span className="text-muted-foreground">{t("Shutter", "Verschluss")}</span><span>{String(enrichedData.exif.shutter)}s</span></>}
            {enrichedData.exif.focal_length && <><span className="text-muted-foreground">{t("Focal", "Brennweite")}</span><span>{String(enrichedData.exif.focal_length)}mm</span></>}
            {enrichedData.exif.date_taken && <><span className="text-muted-foreground">{t("Date", "Datum")}</span><span className="truncate">{String(enrichedData.exif.date_taken)}</span></>}
            {enrichedData.exif.megapixels != null && <><span className="text-muted-foreground">MP</span><span>{String(enrichedData.exif.megapixels)}</span></>}
          </div>
        </div>
      )}

      {enrichedData?.auto_tags && enrichedData.auto_tags.length > 0 && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs font-semibold">{t("Auto Tags", "Auto-Tags")}</span>
          <div className="flex flex-wrap gap-1 mt-1">
            {enrichedData.auto_tags.map(tag => (
              <Badge key={tag} variant="secondary" className="text-[9px]">{tag.replace(":", ": ")}</Badge>
            ))}
          </div>
        </div>
      )}

      {enrichedData?.faces && enrichedData.faces.length > 0 && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs font-semibold">{t("People", "Personen")}</span>
          <div className="mt-1 space-y-1">
            {enrichedData.faces.map((face, index) => (
              <Badge key={`${face.name}-${index}`} variant="secondary" className="text-xs">{face.name}</Badge>
            ))}
          </div>
        </div>
      )}

      {enrichedData?.colors && enrichedData.colors.length > 0 && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs font-semibold">{t("Colors", "Farben")}</span>
          <div className="mt-1 flex gap-1">
            {enrichedData.colors.map((color, index) => (
              <span key={`${color}-${index}`} className="inline-block h-4 w-4 rounded-full border" style={{ backgroundColor: color }} title={color} />
            ))}
          </div>
        </div>
      )}

      {enrichedData?.has_duplicates && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs text-yellow-500 font-semibold">{t("Has duplicates", "Hat Duplikate")}</span>
        </div>
      )}

      <div className="flex items-center justify-between mt-3 pt-3 border-t">
        <span className="text-xs text-muted-foreground">{t("Flag", "Markierung")}</span>
        <PickRejectBar
          flagState={fileFlags[selectedFile.path] || "none"}
          onFlag={(state) => onSetFlag(selectedFile.path, state)}
          compact
        />
      </div>

      <div className="mt-3 pt-3 border-t">
        <span className="text-xs text-muted-foreground">{t("Tags", "Tags")}</span>
        <div className="mt-1">
          <TagInput
            tags={fileTags[selectedFile.path] || []}
            onChange={(tags) => onUpdateTags(selectedFile.path, tags)}
          />
        </div>
      </div>

      {enrichedData?.auto_tags && enrichedData.auto_tags.length > 0 && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs text-muted-foreground">{t("Auto tags", "Auto-Tags")}</span>
          <div className="mt-1">
            <TagCloud tags={enrichedData.auto_tags} onTagClick={onSelectAutoTag} max={15} />
          </div>
        </div>
      )}

      {enrichedData?.gps?.lat != null && enrichedData.gps.lon != null && (
        <div className="mt-3 pt-3 border-t">
          <span className="text-xs text-muted-foreground">{t("GPS", "GPS")}</span>
          <div className="mt-1 text-xs text-muted-foreground">
            {String(enrichedData.gps.lat)}, {String(enrichedData.gps.lon)}
          </div>
          <div className="mt-2 rounded overflow-hidden border">
            <img
              src={`https://staticmap.openstreetmap.de/staticmap.php?center=${encodeURIComponent(String(enrichedData.gps.lat))},${encodeURIComponent(String(enrichedData.gps.lon))}&zoom=12&size=400x200&markers=${encodeURIComponent(String(enrichedData.gps.lat))},${encodeURIComponent(String(enrichedData.gps.lon))},red-pushpin`}
              alt={t("Map location", "Kartenposition")}
              className="w-full h-32 object-cover"
              width="400"
              height="200"
              loading="lazy"
              decoding="async"
            />
          </div>
          <div className="mt-2">
            <Button variant="outline" size="sm" onClick={openMap}>
              <MapPin className="h-3 w-3 mr-1" />
              {t("View on map", "Auf Karte zeigen")}
            </Button>
          </div>
        </div>
      )}

      <div className="mt-3 pt-3 border-t">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onQuickRenameChange({ path: selectedFile.path, name: selectedFile.name })}
        >
          <Pencil className="h-3 w-3 mr-1" /> {t("Quick Rename", "Schnell umbenennen")}
        </Button>
        {quickRename?.path === selectedFile.path && (
          <div className="mt-2 flex gap-1">
            <Input
              value={quickRename.name}
              onChange={(event) => onQuickRenameChange({ ...quickRename, name: event.target.value })}
              className="text-xs h-7"
              onKeyDown={async (event) => {
                if (event.key === "Enter") {
                  await onSubmitQuickRename(quickRename.path, quickRename.name, selectedFile.name)
                }
              }}
              autoFocus
            />
            <Button
              size="sm"
              className="h-7"
              onClick={async () => {
                await onSubmitQuickRename(quickRename.path, quickRename.name, selectedFile.name)
              }}
              disabled={actionLoading === quickRename.path || !quickRename.name.trim()}
            >
              {t("OK", "OK")}
            </Button>
            <Button variant="ghost" size="sm" className="h-7" onClick={() => onQuickRenameChange(null)}>
              {t("Cancel", "Abbrechen")}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
