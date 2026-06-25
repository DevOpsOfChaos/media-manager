import { useT } from "@/lib/i18n"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { toast } from "@/lib/toast"
import { Copy, FolderOpen, Loader2, Mail } from "lucide-react"
import { fileExport, fileReveal } from "@/lib/tauri-bridge"
import { useState } from "react"

interface EmailShareProps {
  selectedPaths: string[]
  onClose?: () => void
}

export function EmailShare({ selectedPaths, onClose }: EmailShareProps) {
  const t = useT()
  const [busyAction, setBusyAction] = useState<"email" | "resize" | "copy" | null>(null)
  const [preparedPaths, setPreparedPaths] = useState<string[]>([])

  const fileNames = selectedPaths.map((path) => path.split("/").pop() || path.split("\\").pop() || path)

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast("success", successMessage)
      return true
    } catch {
      toast("error", t("Could not copy to clipboard", "Konnte nicht in die Zwischenablage kopieren"))
      return false
    }
  }

  const handleEmailShare = async () => {
    setBusyAction("email")
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener")
      const subject = encodeURIComponent(t("Shared from Media Manager", "Geteilt von Media Manager"))
      const body = encodeURIComponent(
        fileNames.join(", ") +
        "\n\n" + t("These files were selected in Media Manager. Add attachments manually in your mail app.", "Diese Dateien wurden in Media Manager ausgewählt. Anhänge bitte im Mailprogramm manuell hinzufügen.")
      )
      await openUrl(`mailto:?subject=${subject}&body=${body}`)
      toast("info", t("Email draft opened", "E-Mail-Entwurf geöffnet"))
    } catch {
      const list = fileNames.join("\n")
      await copyText(
        list,
        t("File list copied. Paste it into your email client.", "Dateiliste kopiert. Im E-Mail-Client einfügen."),
      )
    }
    finally { setBusyAction(null) }
  }

  const handleResizeAndShare = async () => {
    setBusyAction("resize")
    try {
      const exportedPaths: string[] = []
      for (const path of selectedPaths.slice(0, 10)) {
        const outPath = path.replace(/\.[^.]+$/, "_shared.jpg")
        try {
          await fileExport(path, outPath, 1200, 80)
          exportedPaths.push(outPath)
        } catch {}
      }
      if (exportedPaths.length === 0) {
        toast("error", t("No resized files could be created.", "Es konnten keine verkleinerten Dateien erstellt werden."))
        return
      }
      setPreparedPaths(exportedPaths)
      await fileReveal(exportedPaths[0]).catch(() => {})
      const { openUrl } = await import("@tauri-apps/plugin-opener")
      const subject = encodeURIComponent(t("Shared photos from Media Manager", "Geteilte Fotos von Media Manager"))
      const body = encodeURIComponent(
        t("Resized copies were created. Attach these files:", "Verkleinerte Kopien wurden erstellt. Diese Dateien anhängen:") +
        "\n\n" +
        exportedPaths.join("\n")
      )
      await copyText(
        exportedPaths.join("\n"),
        t("Attachment file list copied", "Dateiliste für Anhänge kopiert"),
      )
      await openUrl(`mailto:?subject=${subject}&body=${body}`)
      toast(
        "success",
        t(`${exportedPaths.length} resized copies prepared`, `${exportedPaths.length} verkleinerte Kopien vorbereitet`),
      )
    } catch {
      toast("error", t("Could not prepare resized email share.", "E-Mail-Freigabe mit verkleinerten Dateien konnte nicht vorbereitet werden."))
    }
    finally { setBusyAction(null) }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Mail className="h-4 w-4" />
          {t("Share via Email", "Per E-Mail teilen")}
        </CardTitle>
        <CardDescription>
          {selectedPaths.length === 1
            ? t("Share 1 photo", "1 Foto teilen")
            : t(`Share ${selectedPaths.length} photos`, `${selectedPaths.length} Fotos teilen`)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Button size="sm" variant="outline" onClick={handleEmailShare} className="text-xs" disabled={busyAction !== null}>
          {busyAction === "email" ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Mail className="h-3 w-3 mr-1" />}
          {t("Open Email Client", "E-Mail-Client öffnen")}
        </Button>
        <Button size="sm" variant="outline" onClick={handleResizeAndShare} className="text-xs" disabled={busyAction !== null}>
          {busyAction === "resize" ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Mail className="h-3 w-3 mr-1" />}
          {t("Resize & prepare email", "Verkleinern & E-Mail vorbereiten")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => copyText(fileNames.join("\n"), t("File list copied", "Dateiliste kopiert"))}
          className="text-xs"
          disabled={busyAction !== null}
        >
          <Copy className="h-3 w-3 mr-1" /> {t("Copy file list", "Dateiliste kopieren")}
        </Button>
        {preparedPaths.length > 0 && (
          <div className="rounded-md border border-border/60 bg-muted/30 p-2 space-y-2">
            <p className="text-[10px] font-medium">
              {t(`${preparedPaths.length} prepared copies ready`, `${preparedPaths.length} vorbereitete Kopien bereit`)}
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="text-xs"
                onClick={() => fileReveal(preparedPaths[0]).catch(() => {})}
              >
                <FolderOpen className="h-3 w-3 mr-1" /> {t("Show prepared files", "Vorbereitete Dateien zeigen")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="text-xs"
                onClick={() => copyText(preparedPaths.join("\n"), t("Prepared file paths copied", "Pfade der vorbereiteten Dateien kopiert"))}
              >
                <Copy className="h-3 w-3 mr-1" /> {t("Copy prepared paths", "Vorbereitete Pfade kopieren")}
              </Button>
            </div>
          </div>
        )}
        {selectedPaths.length > 10 && (
          <p className="text-[10px] text-amber-600 dark:text-amber-400">
            {t("Resize mode currently prepares at most 10 files per batch.", "Der Verkleinern-Modus bereitet aktuell höchstens 10 Dateien pro Durchgang vor.")}
          </p>
        )}
        <p className="text-[10px] text-muted-foreground">
          {t("This tool cannot attach files directly to your mail app. It prepares the list and optional resized copies so the next step is explicit.", "Dieses Werkzeug kann Dateien nicht direkt an dein Mailprogramm anhängen. Es bereitet die Liste und optional verkleinerte Kopien vor, damit der nächste Schritt klar ist.")}
        </p>
        <div className="pt-1">
          <Button size="sm" variant="ghost" onClick={onClose} className="text-xs" disabled={busyAction !== null}>
            {t("Close", "Schließen")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
