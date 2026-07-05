import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react"
import { listen } from "@tauri-apps/api/event"
import type { ProgressEvent } from "@/types"
import { isTauriAppAvailable } from "@/lib/tauri-bridge"

export interface ProgressState {
  active: boolean
  label: string
  current: number
  total: number
  startedAt: number
}

interface ProgressContextType {
  progress: ProgressState
  startProgress: (label: string, total: number) => void
  updateProgress: (current: number) => void
  finishProgress: () => void
}

const ProgressContext = createContext<ProgressContextType | null>(null)

export function ProgressProvider({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: "",
    current: 0,
    total: 0,
    startedAt: 0,
  })

  useEffect(() => {
    if (!isTauriAppAvailable()) return

    const unlistenStarted = listen<{ label: string }>("operation:started", (event) => {
      setProgress((prev) => ({
        active: true,
        label: event.payload.label,
        current: prev.active ? prev.current : 0,
        total: prev.active ? prev.total : 0,
        startedAt: prev.active ? prev.startedAt : Date.now(),
      }))
    })

    const unlistenProgress = listen<ProgressEvent>("operation:progress", (event) => {
      const p = event.payload
      const total = Math.max(p.total, 0)
      setProgress((prev) => ({
        active: true,
        label: p.label || prev.label,
        current: Math.min(Math.max(p.current, 0), total),
        total,
        startedAt: prev.startedAt || Date.now(),
      }))
    })

    const unlistenCompleted = listen("operation:completed", () => {
      setProgress((prev) => ({
        ...prev,
        current: prev.total || prev.current,
        active: false,
      }))
    })

    return () => {
      unlistenStarted.then(fn => fn())
      unlistenProgress.then(fn => fn())
      unlistenCompleted.then(fn => fn())
    }
  }, [])

  const startProgress = useCallback((label: string, total: number) => {
    setProgress({
      active: true,
      label,
      current: 0,
      total: Math.max(total, 0),
      startedAt: Date.now(),
    })
  }, [])

  const updateProgress = useCallback((current: number) => {
    setProgress(prev => ({
      ...prev,
      current: Math.min(Math.max(current, 0), prev.total),
    }))
  }, [])

  const finishProgress = useCallback(() => {
    setProgress(prev => ({ ...prev, active: false }))
  }, [])

  return (
    <ProgressContext.Provider value={{ progress, startProgress, updateProgress, finishProgress }}>
      {children}
    </ProgressContext.Provider>
  )
}

export function useProgress() {
  const ctx = useContext(ProgressContext)
  if (!ctx) {
    return {
      progress: { active: false, label: "", current: 0, total: 0, startedAt: 0 },
      startProgress: () => {},
      updateProgress: () => {},
      finishProgress: () => {},
    } as ProgressContextType
  }
  return ctx
}
