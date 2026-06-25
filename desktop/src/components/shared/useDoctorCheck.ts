import { useCallback, useEffect, useMemo, useState } from "react"
import { doctorCheck, isTauriAppAvailable, type DoctorReport } from "@/lib/tauri-bridge"

interface UseDoctorCheckOptions {
  autoRun?: boolean
  command?: string
  excludePatterns?: string[]
  includePatterns?: string[]
  sourceDirs: string[]
  targetRoot?: string
}

export function useDoctorCheck({
  autoRun = false,
  command = "organize",
  excludePatterns = [],
  includePatterns = [],
  sourceDirs,
  targetRoot,
}: UseDoctorCheckOptions) {
  const [loading, setLoading] = useState(false)
  const [report, setReport] = useState<DoctorReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  const sourceSignature = useMemo(() => sourceDirs.join("||"), [sourceDirs])
  const includeSignature = useMemo(() => includePatterns.join("||"), [includePatterns])
  const excludeSignature = useMemo(() => excludePatterns.join("||"), [excludePatterns])
  const stableSourceDirs = useMemo(() => [...sourceDirs], [sourceSignature])
  const stableIncludePatterns = useMemo(() => [...includePatterns], [includeSignature])
  const stableExcludePatterns = useMemo(() => [...excludePatterns], [excludeSignature])

  const runCheck = useCallback(async () => {
    if (stableSourceDirs.length === 0) return null
    if (!isTauriAppAvailable()) {
      setReport(null)
      setLoading(false)
      setError("Desktop bridge unavailable in browser preview. Readiness checks require the Tauri desktop runtime.")
      return null
    }
    setLoading(true)
    setError(null)
    try {
      const result = await doctorCheck({
        command,
        source_dirs: stableSourceDirs,
        target_root: targetRoot || undefined,
        include_patterns: stableIncludePatterns,
        exclude_patterns: stableExcludePatterns,
      })
      setReport(result)
      return result
    } catch (e) {
      setReport(null)
      setError(e instanceof Error ? e.message : String(e))
      return null
    } finally {
      setLoading(false)
    }
  }, [command, stableExcludePatterns, stableIncludePatterns, stableSourceDirs, targetRoot])

  useEffect(() => {
    setReport(null)
    setError(null)
  }, [command, excludeSignature, includeSignature, sourceSignature, targetRoot])

  useEffect(() => {
    if (!autoRun || stableSourceDirs.length === 0) return
    void runCheck()
  }, [autoRun, runCheck, stableSourceDirs.length])

  return {
    error,
    loading,
    report,
    runCheck,
  }
}
