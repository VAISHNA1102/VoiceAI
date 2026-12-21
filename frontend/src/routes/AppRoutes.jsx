import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { AppLayout } from '../layouts/AppLayout'
import { CandidateWorkspaceLayout } from '../layouts/CandidateWorkspaceLayout'
import { DashboardLayout } from '../layouts/DashboardLayout'
import { CandidateDetailsPage } from '../pages/CandidateDetailsPage'
import { CandidateWorkspaceOverviewPage } from '../pages/CandidateWorkspaceOverviewPage'
import { CandidateWorkspaceResumePage } from '../pages/CandidateWorkspaceResumePage'
import { CandidateWorkspaceScreeningPage } from '../pages/CandidateWorkspaceScreeningPage'
import { CandidateWorkspaceAssessmentPage } from '../pages/CandidateWorkspaceAssessmentPage'
import { CandidateWorkspaceAudioPage } from '../pages/CandidateWorkspaceAudioPage'
import { CandidateWorkspaceActivityPage } from '../pages/CandidateWorkspaceActivityPage'
import { CandidatesPage } from '../pages/CandidatesPage'
import { DashboardPage } from '../pages/DashboardPage'
import { LoginPage } from '../pages/LoginPage'
import { NewCandidatePage } from '../pages/NewCandidatePage'
import { ProtectedRoute } from './ProtectedRoute'

function LoginRoute() {
  const { isAuthenticated } = useAuth()
  return isAuthenticated
    ? <Navigate to="/dashboard" replace />
    : <LoginPage />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginRoute />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/candidates" element={<CandidatesPage />} />
            <Route
              path="/candidates/:candidateId"
              element={<CandidateDetailsPage />}
            />
            <Route
              path="/candidates/:candidateId/workspace"
              element={<CandidateWorkspaceLayout />}
            >
              <Route index element={<Navigate to="overview" replace />} />
              <Route
                path="overview"
                element={<CandidateWorkspaceOverviewPage />}
              />
              <Route
                path="resume"
                element={<CandidateWorkspaceResumePage />}
              />
              <Route
                path="screening"
                element={<CandidateWorkspaceScreeningPage />}
              />
              <Route
                path="assessment"
                element={<CandidateWorkspaceAssessmentPage />}
              />
              <Route
                path="audio"
                element={<CandidateWorkspaceAudioPage />}
              />
              <Route
                path="activity"
                element={<CandidateWorkspaceActivityPage />}
              />
            </Route>
            <Route
              path="/candidates/new"
              element={<NewCandidatePage />}
            />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
