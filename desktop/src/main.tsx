import React, { Suspense, lazy } from "react"
import ReactDOM from "react-dom/client"
import { BrowserRouter, Routes, Route } from "react-router-dom"
import { Loader2 } from "lucide-react"
import App from "./App"
import "./index.css"

const DashboardPage = lazy(() => import("./pages/DashboardPage"))
const LibraryPage = lazy(() => import("./pages/LibraryPage"))
const OrganizePage = lazy(() => import("./pages/OrganizePage"))
const DuplicatesPage = lazy(() => import("./pages/DuplicatesPage"))
const PeoplePage = lazy(() => import("./pages/PeoplePage"))
const HistoryPage = lazy(() => import("./pages/HistoryPage"))
const RunDetailPage = lazy(() => import("./pages/RunDetailPage"))
const ReviewWorkbenchPage = lazy(() => import("./pages/ReviewWorkbenchPage"))
const SettingsPage = lazy(() => import("./pages/SettingsPage"))
const OnboardingPage = lazy(() => import("./pages/OnboardingPage"))
const TripPage = lazy(() => import("./pages/TripPage"))
const WorkflowRunnerPage = lazy(() => import("./pages/WorkflowRunnerPage"))
const RenamePage = lazy(() => import("./pages/RenamePage"))
const FaceTimelinePage = lazy(() => import("./pages/FaceTimelinePage"))
const AboutPage = lazy(() => import("./pages/AboutPage"))

setTimeout(() => {
  import("./pages/LibraryPage")
  import("./pages/OrganizePage")
}, 2000)

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route element={<App />}>
          <Route
            index
            element={
              <Suspense fallback={<PageFallback />}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route
            path="library"
            element={
              <Suspense fallback={<PageFallback />}>
                <LibraryPage />
              </Suspense>
            }
          />
          <Route
            path="organize"
            element={
              <Suspense fallback={<PageFallback />}>
                <OrganizePage />
              </Suspense>
            }
          />
          <Route
            path="duplicates"
            element={
              <Suspense fallback={<PageFallback />}>
                <DuplicatesPage />
              </Suspense>
            }
          />
          <Route
            path="people"
            element={
              <Suspense fallback={<PageFallback />}>
                <PeoplePage />
              </Suspense>
            }
          />
          <Route
            path="history"
            element={
              <Suspense fallback={<PageFallback />}>
                <HistoryPage />
              </Suspense>
            }
          />
          <Route
            path="history/:runId"
            element={
              <Suspense fallback={<PageFallback />}>
                <RunDetailPage />
              </Suspense>
            }
          />
          <Route
            path="review"
            element={
              <Suspense fallback={<PageFallback />}>
                <ReviewWorkbenchPage />
              </Suspense>
            }
          />
          <Route
            path="onboarding"
            element={
              <Suspense fallback={<PageFallback />}>
                <OnboardingPage />
              </Suspense>
            }
          />
          <Route
            path="settings"
            element={
              <Suspense fallback={<PageFallback />}>
                <SettingsPage />
              </Suspense>
            }
          />
          <Route
            path="trip"
            element={
              <Suspense fallback={<PageFallback />}>
                <TripPage />
              </Suspense>
            }
          />
          <Route
            path="workflow"
            element={
              <Suspense fallback={<PageFallback />}>
                <WorkflowRunnerPage />
              </Suspense>
            }
          />
          <Route
            path="rename"
            element={
              <Suspense fallback={<PageFallback />}>
                <RenamePage />
              </Suspense>
            }
          />
          <Route
            path="about"
            element={
              <Suspense fallback={<PageFallback />}>
                <AboutPage />
              </Suspense>
            }
          />
          <Route
            path="people/timeline"
            element={
              <Suspense fallback={<PageFallback />}>
                <FaceTimelinePage />
              </Suspense>
            }
          />
          <Route
            path="face-timeline"
            element={
              <Suspense fallback={<PageFallback />}>
                <FaceTimelinePage />
              </Suspense>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
)

function PageFallback() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <Loader2 className="h-8 w-8 animate-spin" />
    </div>
  )
}
