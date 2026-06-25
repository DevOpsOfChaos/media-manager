import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StarRating } from "@/components/shared/StarRating"
import { Check, Download, FolderOpen, FolderSync, Mail, Trash2, X } from "lucide-react"

interface LibraryBatchActionBarProps {
  applyBatchFlag: (value: "pick" | "reject") => void
  applyBatchRating: (value: number) => void
  applyBatchTag: () => void
  batchActionLoading: string | null
  batchTagInput: string
  onBatchDelete: () => void
  onBatchTagInputChange: (value: string) => void
  onClear: () => void
  onExport: () => void
  onOrganize: () => void
  onRevealFirst: () => void
  onShare: () => void
  selectedCount: number
  t: (en: string, de: string) => string
}

export function LibraryBatchActionBar({
  applyBatchFlag,
  applyBatchRating,
  applyBatchTag,
  batchActionLoading,
  batchTagInput,
  onBatchDelete,
  onBatchTagInputChange,
  onClear,
  onExport,
  onOrganize,
  onRevealFirst,
  onShare,
  selectedCount,
  t,
}: LibraryBatchActionBarProps) {
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-background border shadow-lg rounded-lg px-4 py-2 flex items-center gap-3 z-40">
      <span className="text-sm font-medium">{selectedCount} {t("selected", "ausgewählt")}</span>

      <Button variant="destructive" size="sm" onClick={onBatchDelete} disabled={batchActionLoading === "delete"}>
        <Trash2 className="h-3 w-3 mr-1" /> {t("Delete selected", "Auswahl löschen")}
      </Button>

      <Input
        value={batchTagInput}
        onChange={e => onBatchTagInputChange(e.target.value)}
        placeholder={t("Add tag to selected...", "Tag zu Auswahl hinzufügen...")}
        className="text-xs w-40"
        onKeyDown={e => {
          if (e.key === "Enter" && batchTagInput.trim()) {
            applyBatchTag()
          }
        }}
      />

      <StarRating value={0} size="sm" onChange={applyBatchRating} />

      <Button size="sm" variant="outline" onClick={() => applyBatchFlag("pick")}>
        <Check className="h-3 w-3 mr-1 text-green-500" /> {t("Pick all", "Alle wählen")}
      </Button>

      <Button size="sm" variant="outline" onClick={() => applyBatchFlag("reject")}>
        <X className="h-3 w-3 mr-1 text-red-500" /> {t("Reject all", "Alle ablehnen")}
      </Button>

      <Button size="sm" variant="outline" onClick={onRevealFirst}>
        <FolderOpen className="h-3 w-3 mr-1" /> {t("Reveal", "Zeigen")}
      </Button>

      <Button size="sm" variant="outline" onClick={onShare}>
        <Mail className="h-3 w-3 mr-1" /> {t("Share", "Teilen")}
      </Button>

      <Button size="sm" variant="outline" onClick={onExport}>
        <Download className="h-3 w-3 mr-1" /> {t("Export selected", "Auswahl exportieren")}
      </Button>

      <Button variant="outline" size="sm" onClick={onOrganize}>
        <FolderSync className="h-3 w-3 mr-1" /> {t("Organize selected", "Auswahl organisieren")}
      </Button>

      <Button size="sm" variant="outline" onClick={onClear}>
        {t("Clear", "Löschen")}
      </Button>
    </div>
  )
}
