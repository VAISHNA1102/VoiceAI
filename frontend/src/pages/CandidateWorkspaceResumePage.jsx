import { useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import {
  ResumeProfileSection,
  ResumeSection,
} from './CandidateDetailsPage'

export function CandidateWorkspaceResumePage() {
  const { candidateId } = useParams()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const {
    resumes,
    resumesLoading,
    resumesError,
    refreshResumes,
    latestResume,
    profile,
    profileLoading,
    profileError,
    profileUnavailable,
    refreshProfile,
    profileMutationBusy,
    profileMutationError,
    profileMutationSuccess,
    parseResume,
    saveResumeReview,
    confirmResume,
  } = useOutletContext()

  function handleUnauthorized() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-w-0 space-y-5">
      <ResumeSection
        resumes={resumes}
        loading={resumesLoading}
        error={resumesError}
        onRetry={refreshResumes}
        candidateId={candidateId}
        onUnauthorized={handleUnauthorized}
      />
      <ResumeProfileSection
        profile={profile}
        loading={profileLoading}
        error={profileError}
        unavailable={profileUnavailable}
        resumeLoading={resumesLoading}
        onRetry={refreshProfile}
        resumeId={latestResume?.id}
        onParse={parseResume}
        onSaveReview={saveResumeReview}
        onConfirm={confirmResume}
        mutationBusy={profileMutationBusy}
        mutationError={profileMutationError}
        mutationSuccess={profileMutationSuccess}
        compactSkills
      />
    </div>
  )
}
