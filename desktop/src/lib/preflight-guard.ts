import { trackError } from "@/lib/error-tracker"
import { doctorCheck, isTauriAppAvailable } from "@/lib/tauri-bridge"

export interface PreflightResult {
  ok: boolean
  python: boolean
  exiftool: boolean
  sourceExists: boolean
  issues: string[]
}

export async function runPreflight(sourceDir?: string): Promise<PreflightResult> {
  if (!isTauriAppAvailable()) {
    return {
      ok: false,
      python: false,
      exiftool: false,
      sourceExists: false,
      issues: ["Desktop bridge unavailable in browser preview"],
    }
  }

  try {
    const report = await doctorCheck({
      command: "general",
      source_dirs: sourceDir ? [sourceDir] : [],
    })
    return {
      ok: report.ready,
      python: true,
      exiftool: !report.diagnostics.some((item) => item.code.startsWith("exiftool.") && item.severity === "error"),
      sourceExists: report.source_previews.every((source) => source.exists && source.is_dir),
      issues: report.diagnostics
        .filter((item) => item.severity !== "info")
        .map((item) => item.hint ? `${item.message} ${item.hint}` : item.message),
    }
  } catch (e) {
    trackError("preflight", e)
    return {
      ok: false,
      python: false,
      exiftool: false,
      sourceExists: false,
      issues: ["Preflight check failed"],
    }
  }
}
