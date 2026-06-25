import { useEffect } from "react"
import type { DoctorReport } from "@/lib/tauri-bridge"
import { useDoctorCheck } from "@/components/shared/useDoctorCheck"
import { DoctorCheckSurface } from "@/components/shared/DoctorCheckSurface"

interface PreflightCheckProps {
  sourceDirs: string[]
  targetRoot?: string
  command?: string
  onReady?: (report: DoctorReport) => void
}

export function PreflightCheck({ sourceDirs, targetRoot, command = "organize", onReady }: PreflightCheckProps) {
  const { error, loading, report, runCheck } = useDoctorCheck({
    command,
    sourceDirs,
    targetRoot,
  })

  useEffect(() => {
    if (report?.ready) onReady?.(report)
  }, [onReady, report])

  return (
    <DoctorCheckSurface
      error={error}
      loading={loading}
      mode="manual"
      onRun={() => { void runCheck() }}
      report={report}
      sourceCount={sourceDirs.length}
    />
  )
}
