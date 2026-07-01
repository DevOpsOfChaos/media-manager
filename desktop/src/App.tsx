import { useEffect, useState, Component, type ReactNode, lazy, Suspense } from "react"
import { useNavigate, useLocation, Outlet } from "react-router-dom"
import { useSettingsStore } from "@/stores/settings-store"
import { useT } from "@/lib/i18n"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { AppSidebar } from "@/components/layout/AppSidebar"
import { ErrorBoundary } from "@/components/shared/ErrorBoundary"
import { WelcomeDialog } from "@/components/shared/WelcomeDialog"
import { OnboardingTour } from "@/components/shared/OnboardingTour"
import { ProgressOverlay } from "@/components/shared/ProgressOverlay"
import { MiniProgressOverlay } from "@/components/shared/MiniProgressOverlay"
import { ProgressProvider } from "@/lib/progress-context"

const CommandPalette = lazy(() => import("@/components/shared/CommandPalette").then(m => ({ default: m.CommandPalette })))
import { NotificationSystem } from "@/components/shared/NotificationSystem"
import { ToastContainer } from "@/components/shared/ToastContainer"
import { KeyboardShortcuts } from "@/components/shared/KeyboardShortcuts"
import { isTauriAppAvailable, runtimeDiagnostics, libraryStats, type RuntimeDiagnostics } from "@/lib/tauri-bridge"

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex items-center justify-center min-h-screen p-8">
          <div className="text-center space-y-4 max-w-md">
            <h1 className="text-xl font-bold text-red-500">App Error</h1>
            <p className="text-sm text-muted-foreground">{this.state.error.message}</p>
            <button onClick={() => { this.setState({ error: null }); window.location.reload() }}
              className="px-4 py-2 bg-primary text-primary-foreground rounded">
              Reload App
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function App() {
  const { settings, loaded: settingsLoaded, load: loadSettings } = useSettingsStore()
  const navigate = useNavigate()
  const location = useLocation()
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [showOnboardingTour, setShowOnboardingTour] = useState(false)
  const t = useT()
  const [dryRun] = useState(() => localStorage.getItem("dry_run") === "true")
  const [isFirstLaunch, setIsFirstLaunch] = useState(false)
  const [isTouchDevice, setIsTouchDevice] = useState(false)
  const [bridgeStatus, setBridgeStatus] = useState<"ok" | "warning" | "error" | "checking">("checking")
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null)
  const [fileCount, setFileCount] = useState<number | null>(null)

  useEffect(() => {
    loadSettings()
  }, [])

  useEffect(() => {
    if (!settingsLoaded) return
    const completed = localStorage.getItem("onboarding_complete") === "true"
    if (settings.show_onboarding && !completed && location.pathname === "/") {
      navigate("/onboarding", { replace: true })
    }
  }, [settingsLoaded, settings?.show_onboarding, location.pathname])

  useEffect(() => {
    if (!settingsLoaded) return
    const completed = localStorage.getItem("onboarding_complete") === "true"
    if (!completed && !settings.show_onboarding && location.pathname !== "/onboarding") {
      setShowOnboardingTour(true)
    }
  }, [settingsLoaded, settings?.show_onboarding, location.pathname])

  useEffect(() => {
    localStorage.setItem("has_launched_before", "true")
  }, [])

  useEffect(() => {
    if (!isTauriAppAvailable()) {
      setBridgeStatus("warning")
      return
    }
    runtimeDiagnostics()
      .then((diagnostics) => {
        setDiagnostics(diagnostics)
        setBridgeStatus(diagnostics.python_reachable ? "ok" : "error")
      })
      .catch(() => setBridgeStatus("error"))
  }, [])

  useEffect(() => {
    if (!isTauriAppAvailable()) return
    const src = localStorage.getItem("default_source_dir")
    if (!src) return
    libraryStats({ source_dir: src, sample_limit: 1 })
      .then(stats => setFileCount(stats.total_files))
      .catch(() => {})
  }, [])

  useEffect(() => { setIsTouchDevice("ontouchstart" in window) }, [])

  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return

      if (e.ctrlKey) {
        switch (e.key) {
          case "1": e.preventDefault(); navigate("/"); break
          case "2": e.preventDefault(); navigate("/library"); break
          case "3": e.preventDefault(); navigate("/organize"); break
          case "4": e.preventDefault(); navigate("/duplicates"); break
          case "5": e.preventDefault(); navigate("/people"); break
          case ",": e.preventDefault(); navigate("/settings"); break
        }
        return
      }

      if (e.key === "?") {
        e.preventDefault()
        setShortcutsOpen(true)
      }
      if (e.key === "F11") {
        e.preventDefault()
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen()
        } else {
          document.exitFullscreen()
        }
      }
    }
    window.addEventListener("keydown", handle)
    return () => window.removeEventListener("keydown", handle)
  }, [navigate])

  return (
    <ProgressProvider>
      <TooltipProvider delayDuration={isTouchDevice ? 999999 : 600} skipDelayDuration={200}>
        <SidebarProvider>
          <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded">
            Skip to main content
          </a>
          <div id="announcements" className="sr-only" aria-live="polite" aria-atomic="true" />
          <AppSidebar />
          <SidebarInset>
            <ErrorBoundary>
              {dryRun && (
                <div className="bg-amber-100 dark:bg-amber-900/30 border-b border-amber-300 dark:border-amber-700 px-4 py-1.5 text-center text-xs text-amber-800 dark:text-amber-300">
                  {t("\u26A0\uFE0F DRY-RUN MODE ACTIVE \u2014 No files will be modified. Disable in sidebar.",
                     "\u26A0\uFE0F DRY-RUN-MODUS AKTIV \u2014 Keine Dateien werden ver\u00E4ndert. In der Sidebar deaktivieren.")}
                </div>
              )}
              {bridgeStatus !== "ok" && bridgeStatus !== "checking" && (
                <div className={`border-b px-4 py-2 text-sm ${
                  bridgeStatus === "warning"
                    ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-200"
                    : "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/20 dark:text-red-100"
                }`}>
                  {bridgeStatus === "warning"
                    ? t("Desktop bridge unavailable in browser preview. File operations may be limited.", "Desktop-Bridge in der Browser-Vorschau nicht verfügbar. Dateioperationen können eingeschränkt sein.")
                    : t("Python engine not reachable. Some features unavailable.", "Python-Engine nicht erreichbar. Einige Funktionen sind nicht verfügbar.")}
                </div>
              )}
              <div key={location.pathname} className="page-enter flex min-h-0 flex-1 flex-col overflow-hidden" id="main-content">
                <AppErrorBoundary>
                  <Outlet />
                </AppErrorBoundary>
              </div>
              <StatusBar
                bridgeStatus={bridgeStatus}
                pythonVersion={diagnostics?.python_version}
                backend={settings.face_recognition_backend}
                dryRun={dryRun}
                fileCount={fileCount}
              />
            </ErrorBoundary>
          </SidebarInset>
        </SidebarProvider>
        <ProgressOverlay />
        <Suspense fallback={null}>
        <CommandPalette />
        </Suspense>
        <NotificationSystem />
        <ToastContainer />
        <KeyboardShortcuts open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      </TooltipProvider>
      <MiniProgressOverlay />
      {isFirstLaunch && <WelcomeDialog open={isFirstLaunch} onClose={() => setIsFirstLaunch(false)} />}
      {showOnboardingTour && (
        <OnboardingTour onClose={() => setShowOnboardingTour(false)} />
      )}
    </ProgressProvider>
  )
}

function StatusBar({
  bridgeStatus,
  pythonVersion,
  backend,
  dryRun,
  fileCount,
}: {
  bridgeStatus: "ok" | "warning" | "error" | "checking"
  pythonVersion?: string
  backend?: string
  dryRun: boolean
  fileCount?: number | null
}) {
  const t = useT()
  const status =
    bridgeStatus === "ok" ? t("Ready", "Bereit")
    : bridgeStatus === "checking" ? t("Checking", "Prüfe")
    : bridgeStatus === "warning" ? t("Browser preview", "Browser-Vorschau")
    : t("Engine offline", "Engine offline")
  return (
    <div className="fixed bottom-0 left-0 right-0 z-20 flex h-6 items-center gap-4 border-t border-border bg-background px-3 text-[11px] text-muted-foreground md:left-[var(--sidebar-width)]">
      <span className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${bridgeStatus === "ok" ? "bg-status-success" : bridgeStatus === "error" ? "bg-status-error" : "bg-status-warning"}`} />
        {status}
      </span>
      <span>{t("Backend", "Backend")}: {backend ?? "opencv"}</span>
      <span>Python: {pythonVersion ?? "n/a"}</span>
      {fileCount != null && <span>{fileCount.toLocaleString()} {t("files", "Dateien")}</span>}
      {dryRun && <span className="text-status-warning">{t("Dry-run", "Dry-run")}</span>}
    </div>
  )
}

export default App
