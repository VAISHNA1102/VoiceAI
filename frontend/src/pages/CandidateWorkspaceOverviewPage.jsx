import { useOutletContext } from 'react-router-dom'
import { formatCandidateDate } from '../utils/candidates'

function OverviewFact({ label, value }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 break-words text-sm text-slate-900">{value || '—'}</p>
    </div>
  )
}

function ProfileState({ message, error, onRetry }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-5">
      <p className={`text-sm ${error ? 'text-rose-700' : 'text-slate-600'}`}>
        {error || message}
      </p>
      {error && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 text-sm font-semibold text-indigo-700 hover:text-indigo-900"
        >
          Retry
        </button>
      )}
    </div>
  )
}

export function CandidateWorkspaceOverviewPage() {
  const {
    candidate,
    latestResume,
    resumesLoading,
    resumesError,
    refreshResumes,
    profile,
    profileLoading,
    profileError,
    profileUnavailable,
    refreshProfile,
    activeProfile,
  } = useOutletContext()
  const profileLabel = profile?.reviewStatus === 'CONFIRMED'
    ? 'HR-confirmed profile'
    : profile?.reviewStatus === 'IN_REVIEW'
      ? 'HR-reviewed profile'
      : 'AI-proposed profile'

  return (
    <div className="min-w-0 space-y-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-950">
          Overview
        </h2>
        {/* <p className="mt-1 text-sm text-slate-600">
          Candidate details and the latest available resume profile.
        </p> */}
      </div>
{/* 
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-base font-semibold text-slate-950">Candidate details</h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <OverviewFact label="Candidate ID" value={candidate.id} />
          <OverviewFact label="Date added" value={formatCandidateDate(candidate.createdAt)} />
          <OverviewFact label="Last updated" value={formatCandidateDate(candidate.updatedAt)} />
        </div>
      </section> */}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-950">Resume snapshot</h3>
            <p className="mt-1 text-sm text-slate-500">
              {latestResume
                ? `${latestResume.originalFilename} · Version ${latestResume.version}`
                : 'No resume uploaded'}
            </p>
          </div>
          {activeProfile && (
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
              {profileLabel}
            </span>
          )}
        </div>

        <div className="mt-5">
          {resumesLoading || profileLoading ? (
            <ProfileState message="Loading the latest resume profile..." />
          ) : resumesError ? (
            <ProfileState
              error={resumesError}
              onRetry={refreshResumes}
            />
          ) : profileError ? (
            <ProfileState
              error={profileError}
              onRetry={refreshProfile}
            />
          ) : profileUnavailable || !activeProfile ? (
            <ProfileState
              message={latestResume
                ? 'No resume profile is available for the latest resume yet.'
                : 'Upload a resume to see extracted profile information.'}
            />
          ) : (
            <div className="space-y-5">
              {activeProfile.professionalSummary && (
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Professional summary
                  </h4>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    {activeProfile.professionalSummary}
                  </p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <OverviewFact label="Current role" value={activeProfile.currentRole?.title} />
                <OverviewFact label="Current company" value={activeProfile.currentRole?.company} />
                <OverviewFact
                  label="Experience"
                  value={typeof activeProfile.totalExperienceYears === 'number'
                    ? `${activeProfile.totalExperienceYears} years`
                    : null}
                />
              </div>

              {activeProfile.skills?.length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">Skills</h4>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {activeProfile.skills.map((skill, index) => (
                      <li
                        key={`${skill}-${index}`}
                        className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
                      >
                        {skill}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

      </section>
    </div>
  )
}
