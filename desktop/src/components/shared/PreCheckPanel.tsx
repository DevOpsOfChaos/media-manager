import { useEffect } from "react"
import { useDoctorCheck } from "@/components/shared/useDoctorCheck"
import { DoctorCheckSurface } from "@/components/shared/DoctorCheckSurface"

interface PreCheckPanelProps {
  sourceDirs: string[]
  targetRoot: string
  command?: string
  includePatterns?: string[]
  excludePatterns?: string[]
  onComplete?: (result: PreCheckResult) => void
}

interface PreCheckResult {
  fileCount: number
  estimatedSize: number
  hasIssues: boolean
  issues: string[]
  duration: number
}

export function PreCheckPanel({
  sourceDirs,
  targetRoot,
  command = "organize",
  includePatterns = [],
  excludePatterns = [],
  onComplete,
}: PreCheckPanelProps) {
  const { error, loading, report } = useDoctorCheck({
    autoRun: sourceDirs.length > 0,
    command,
    excludePatterns,
    includePatterns,
    sourceDirs,
    targetRoot,
  })

  useEffect(() => {
    if (!report) return
    const issues = report.diagnostics.map((diagnostic) => diagnostic.message)
    onComplete?.({
      fileCount: report.summary.included_file_count || report.summary.scanned_file_count,
      estimatedSize: 0,
      hasIssues: !report.ready || issues.length > 0,
      issues,
      duration: 0,
    })
  }, [onComplete, report])

  return (
    <DoctorCheckSurface
      error={error}
      excludePatternCount={excludePatterns.length}
      includePatternCount={includePatterns.length}
      loading={loading}
      mode="auto"
      report={report}
      sourceCount={sourceDirs.length}
    />
  )
}
