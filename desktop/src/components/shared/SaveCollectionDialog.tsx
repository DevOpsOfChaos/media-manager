import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

interface SaveCollectionDialogProps {
  collectionName: string
  open: boolean
  onCollectionNameChange: (value: string) => void
  onOpenChange: (open: boolean) => void
  onSave: () => void
  t: (en: string, de: string) => string
}

export function SaveCollectionDialog({
  collectionName,
  open,
  onCollectionNameChange,
  onOpenChange,
  onSave,
  t,
}: SaveCollectionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("Save smart collection", "Intelligente Sammlung speichern")}</DialogTitle>
          <DialogDescription>
            {t("Save the current filters as a reusable collection.", "Die aktuellen Filter als wiederverwendbare Sammlung speichern.")}
          </DialogDescription>
        </DialogHeader>
        <Input
          value={collectionName}
          onChange={e => onCollectionNameChange(e.target.value)}
          onKeyDown={e => e.key === "Enter" && onSave()}
          placeholder={t("Collection name", "Sammlungsname")}
          autoFocus
        />
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t("Cancel", "Abbrechen")}
          </Button>
          <Button variant="default" size="sm" onClick={onSave} disabled={!collectionName.trim()}>
            {t("Save", "Speichern")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
