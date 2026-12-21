import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CandidateStatusBadge } from '../components/dashboard/CandidateStatusBadge'
import { QuestionSetsSection } from '../components/candidates/QuestionSetsSection'
import { AssessmentsSection } from '../components/candidates/AssessmentsSection'
import { ResumeProfileEditor } from '../components/candidates/ResumeProfileEditor'
import { useAuth } from '../hooks/useAuth'
import { useCandidateDetails } from '../hooks/useCandidateDetails'
import { useCandidateResumes } from '../hooks/useCandidateResumes'
import { useResumeProfile } from '../hooks/useResumeProfile'
import { downloadResume, uploadResume } from '../services/resumes'
import { formatCandidateDate } from '../utils/candidates'

function formatFileSize(fileSize) {
  if (!Number.isFinite(fileSize)) {
    return '—'
  }

  if (fileSize < 1024) {
    return `${fileSize} B`
  }

  if (fileSize < 1024 * 1024) {
    return `${(fileSize / 1024).toFixed(1)} KB`
  }

  return `${(fileSize / (1024 * 1024)).toFixed(1)} MB`
}

const MAX_RESUME_SIZE = 5 * 1024 * 1024
const RESUME_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
}

function validateResumeFile(file) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedExtension = RESUME_TYPES[file.type]

  if (!expectedExtension || extension !== expectedExtension) {
    return 'Resume must be a PDF or DOCX file.'
  }

  if (file.size > MAX_RESUME_SIZE) {
    return 'Resume must be 5 MB or smaller.'
  }

  return ''
}

function getResumeUploadError(error) {
  return error?.response?.data?.message
    || error?.message
    || 'The resume could not be uploaded. Please try again.'
}

function LoadingState() {
  return (
    <div className="flex min-h-[420px] items-center justify-center">
      <div className="text-center">
        <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />
        <p className="mt-3 text-sm text-slate-500">Loading candidate...</p>
      </div>
    </div>
  )
}

function PageError({ message, onRetry }) {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-slate-950">
        Candidate information could not be loaded
      </h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
      >
        Try again
      </button>
    </section>
  )
}

function NotFoundState() {
  return (
    <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-slate-950">Candidate not found</h2>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        The candidate ID may be invalid or the candidate may no longer be available.
      </p>
      <Link
        to="/candidates"
        className="mt-5 inline-flex rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        Back to candidates
      </Link>
    </section>
  )
}

export function ResumeSection({
  resumes,
  loading,
  error,
  onRetry,
  candidateId,
  onUnauthorized,
}) {
  const fileInputRef = useRef(null)
  const [downloadingId, setDownloadingId] = useState(null)
  const [downloadError, setDownloadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')

  async function handleDownload(resume) {
    setDownloadingId(resume.id)
    setDownloadError('')

    try {
      await downloadResume({
        candidateId,
        resumeId: resume.id,
        fallbackFilename: resume.originalFilename,
      })
    } catch {
      setDownloadError('The resume could not be downloaded. Please try again.')
    } finally {
      setDownloadingId(null)
    }
  }

  async function handleFileChange(event, replaceLatest = false) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    const validationError = validateResumeFile(file)
    setUploadError(validationError)
    setUploadSuccess('')
    if (validationError) {
      return
    }

    setUploading(true)
    try {
      await uploadResume(candidateId, file)
      setUploadSuccess(
        replaceLatest
          ? 'Latest resume replaced successfully.'
          : 'Resume uploaded successfully.'
      )
      onRetry()
    } catch (error) {
      if (error?.response?.status === 401) {
        onUnauthorized()
        return
      }
      setUploadError(getResumeUploadError(error))
    } finally {
      setUploading(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Resumes</h2>
          <p className="mt-1 text-sm text-slate-500">
            Private resume files uploaded for this candidate
          </p>
        </div>
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(event) => handleFileChange(event, false)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {uploading ? 'Uploading...' : 'Upload Resume'}
          </button>
        </div>
      </div>

      {uploadError && (
        <p role="alert" className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-700 sm:px-6">
          {uploadError}
        </p>
      )}
      {uploadSuccess && (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-5 py-3 text-sm text-emerald-700 sm:px-6">
          {uploadSuccess}
        </p>
      )}

      {loading ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          Loading resumes...
        </div>
      ) : error ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm text-slate-600">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : resumes.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-900">No resumes uploaded</p>
          <p className="mt-1 text-sm text-slate-500">
            Resume files for this candidate will appear here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {downloadError && (
            <p role="alert" className="px-5 py-3 text-sm text-rose-700 sm:px-6">
              {downloadError}
            </p>
          )}
          {resumes.map((resume, index) => (
            <article
              key={resume.id}
              className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6"
            >
              <div>
                <p className="text-sm font-semibold text-slate-950">
                  {resume.originalFilename}
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>{resume.fileType}</span>
                  <span>Version {resume.version}</span>
                  <span>{formatFileSize(resume.fileSize)}</span>
                  <span>Uploaded {formatCandidateDate(resume.uploadedAt)}</span>
                  <span>{resume.extractionStatus}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {index === 0 && (
                  <>
                    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                      Latest
                    </span>
                    <label className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                      Replace Resume
                      <input
                        type="file"
                        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        onChange={(event) => handleFileChange(event, true)}
                        disabled={uploading}
                        className="hidden"
                      />
                    </label>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => handleDownload(resume)}
                  disabled={downloadingId === resume.id}
                  className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {downloadingId === resume.id ? 'Downloading...' : 'Download'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function DetailItem({ label, value }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 text-sm text-slate-900">{value || '—'}</p>
    </div>
  )
}

function ProfileList({ title, items, compact = false }) {
  if (!Array.isArray(items) || items.length === 0) {
    return null
  }

  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-950">{title}</h3>
      <ul className={compact
        ? 'mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4'
        : 'mt-3 space-y-2'}
      >
        {items.map((item, index) => (
          <li
            key={`${title}-${index}`}
            className={compact
              ? 'min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-5 text-slate-700 break-words'
              : 'rounded-xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-700'}
          >
            {typeof item === 'string' ? (
              item
            ) : (
              <>
                <span className="font-medium text-slate-900">
                  {item.name || item.title || '—'}
                </span>
                {item.issuer && (
                  <span className="ml-2 text-slate-600">· {item.issuer}</span>
                )}
                {[item.issueDate, item.expiryDate].filter(Boolean).length > 0 && (
                  <span className="block text-xs text-slate-500">
                    {[item.issueDate, item.expiryDate]
                      .filter(Boolean)
                      .join(' – ')}
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ResumeProfileSection({
  profile,
  loading,
  error,
  unavailable,
  resumeLoading,
  onRetry,
  resumeId,
  onParse,
  onSaveReview,
  onConfirm,
  mutationBusy,
  mutationError,
  mutationSuccess,
  compactSkills = false,
}) {
  const [editing, setEditing] = useState(false)

  if (resumeLoading || loading) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
        <p className="text-sm text-slate-500">Loading resume profile...</p>
      </section>
    )
  }

  if (error) {
    return (
      <section className="rounded-2xl border border-rose-200 bg-white px-6 py-10 text-center shadow-sm">
        <p className="text-sm text-slate-600">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Retry
        </button>
      </section>
    )
  }

  if (unavailable || !profile) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
        <h2 className="text-lg font-semibold text-slate-950">
          Resume profile unavailable
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          No resume profile has been generated for the latest resume.
        </p>
        {(mutationError || mutationSuccess) && (
          <p
            role={mutationError ? 'alert' : 'status'}
            className={`mt-4 text-sm ${
              mutationError ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {mutationError || mutationSuccess}
          </p>
        )}
        {resumeId && (
          <button
            type="button"
            onClick={() => onParse(false)}
            disabled={mutationBusy}
            className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {mutationBusy ? 'Parsing...' : 'Parse Resume'}
          </button>
        )}
      </section>
    )
  }

  const isConfirmed = profile.reviewStatus === 'CONFIRMED'
  const isReviewed = profile.reviewStatus === 'IN_REVIEW'
  const isProcessing = profile.processingStatus === 'PROCESSING'
  const isPending = profile.processingStatus === 'PENDING'
  const isFailed = profile.processingStatus === 'FAILED'

  if (isPending || isProcessing || isFailed) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
        <h2 className="text-lg font-semibold text-slate-950">
          Resume profile processing
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Status: {profile.processingStatus}
          {profile.lastErrorCode ? ` · ${profile.lastErrorCode}` : ''}
        </p>
        {(mutationError || mutationSuccess) && (
          <p
            role={mutationError ? 'alert' : 'status'}
            className={`mt-3 text-sm ${
              mutationError ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {mutationError || mutationSuccess}
          </p>
        )}
        {isFailed && (
          <button
            type="button"
            onClick={() => onParse(true)}
            disabled={mutationBusy}
            className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {mutationBusy ? 'Retrying...' : 'Retry parsing'}
          </button>
        )}
        {isPending && (
          <button
            type="button"
            onClick={() => onParse(false)}
            disabled={mutationBusy}
            className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {mutationBusy ? 'Parsing...' : 'Parse Resume'}
          </button>
        )}
      </section>
    )
  }

  const activeProfile = isConfirmed || isReviewed
    ? profile.reviewedProfile
    : profile.proposedProfile
  const profileLabel = isConfirmed
    ? 'HR-confirmed profile'
    : isReviewed
      ? 'HR-reviewed profile — not confirmed'
      : 'AI-proposed profile — unconfirmed'

  if (!activeProfile) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-sm">
        <p className="text-sm text-slate-500">No profile details are available.</p>
      </section>
    )
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Resume profile</h2>
          <p className="mt-1 text-sm text-slate-500">
            Information extracted from the latest resume
          </p>
        </div>
        <span className={`inline-flex w-fit rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${
          isConfirmed
            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
            : 'bg-amber-50 text-amber-700 ring-amber-200'
        }`}>
          {profileLabel}
        </span>
      </div>

      {(mutationError || mutationSuccess) && (
        <div
          role={mutationError ? 'alert' : 'status'}
          className={`border-b px-5 py-3 text-sm sm:px-6 ${
            mutationError
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {mutationError || mutationSuccess}
        </div>
      )}

      {!isConfirmed && (
        <div className="flex flex-wrap gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={mutationBusy}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Edit profile
            </button>
          )}
          {isReviewed && (
            <button
              type="button"
              onClick={onConfirm}
              disabled={mutationBusy}
              className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {mutationBusy ? 'Confirming...' : 'Confirm Profile'}
            </button>
          )}
        </div>
      )}

      {editing && (
        <div className="border-b border-slate-200 px-5 py-6 sm:px-6">
          <ResumeProfileEditor
            profile={activeProfile}
            busy={mutationBusy}
            onSave={onSaveReview}
            onCancel={() => setEditing(false)}
          />
        </div>
      )}

      <div className="space-y-7 px-5 py-6 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailItem label="Processing status" value={profile.processingStatus} />
          <DetailItem label="Review status" value={profile.reviewStatus} />
          <DetailItem label="Reviewed" value={formatCandidateDate(profile.reviewedAt)} />
          <DetailItem label="Confirmed" value={formatCandidateDate(profile.confirmedAt)} />
        </div>

        {activeProfile.professionalSummary && (
          <div>
            <h3 className="text-sm font-semibold text-slate-950">
              Professional summary
            </h3>
            <p className="mt-3 text-sm leading-6 text-slate-700">
              {activeProfile.professionalSummary}
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <DetailItem
            label="Current role"
            value={activeProfile.currentRole?.title}
          />
          <DetailItem
            label="Current company"
            value={activeProfile.currentRole?.company}
          />
          <DetailItem
            label="Experience"
            value={activeProfile.totalExperienceYears === null
              ? null
              : `${activeProfile.totalExperienceYears} years`}
          />
        </div>

        <ProfileList
          title="Skills"
          items={activeProfile.skills}
          compact={compactSkills}
        />
        <ProfileList title="Achievements" items={activeProfile.achievements} />

        {Array.isArray(activeProfile.employmentHistory)
          && activeProfile.employmentHistory.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-slate-950">
              Employment history
            </h3>
            <div className="mt-3 space-y-3">
              {activeProfile.employmentHistory.map((item, index) => (
                <article key={index} className="rounded-xl bg-slate-50 px-4 py-3">
                  <p className="text-sm font-semibold text-slate-900">
                    {item.title || '—'}{item.company ? ` · ${item.company}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {[item.startDate, item.endDate].filter(Boolean).join(' – ') || '—'}
                  </p>
                  {item.summary && (
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {item.summary}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}

        {Array.isArray(activeProfile.education)
          && activeProfile.education.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-slate-950">Education</h3>
            <div className="mt-3 space-y-3">
              {activeProfile.education.map((item, index) => (
                <article key={index} className="rounded-xl bg-slate-50 px-4 py-3">
                  <p className="text-sm font-semibold text-slate-900">
                    {item.degree || '—'}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {[item.institution, item.fieldOfStudy]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {[item.startDate, item.endDate].filter(Boolean).join(' – ') || '—'}
                  </p>
                </article>
              ))}
            </div>
          </div>
        )}

        {Array.isArray(activeProfile.projects)
          && activeProfile.projects.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-slate-950">Projects</h3>
            <div className="mt-3 space-y-3">
              {activeProfile.projects.map((item, index) => (
                <article key={index} className="rounded-xl bg-slate-50 px-4 py-3">
                  <p className="text-sm font-semibold text-slate-900">
                    {item.name || '—'}
                  </p>
                  {item.description && (
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {item.description}
                    </p>
                  )}
                  {Array.isArray(item.technologies)
                    && item.technologies.length > 0 && (
                    <p className="mt-2 text-xs text-slate-500">
                      {item.technologies.join(', ')}
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}

        <ProfileList title="Certifications" items={activeProfile.certifications} />
      </div>
    </section>
  )
}

export function CandidateDetailsPage() {
  const { candidateId } = useParams()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const {
    candidate,
    loading,
    error,
    notFound,
    unauthorized,
    refresh,
  } = useCandidateDetails(candidateId)
  const {
    resumes,
    loading: resumesLoading,
    error: resumesError,
    unauthorized: resumesUnauthorized,
    refresh: refreshResumes,
  } = useCandidateResumes(candidateId)
  const latestResume = resumes[0]
  const {
    profile,
    loading: profileLoading,
    error: profileError,
    unavailable: profileUnavailable,
    unauthorized: profileUnauthorized,
    refresh: refreshProfile,
    mutationBusy: profileMutationBusy,
    mutationError: profileMutationError,
    mutationSuccess: profileMutationSuccess,
    parse: parseResume,
    saveReview: saveResumeReview,
    confirm: confirmResume,
  } = useResumeProfile(candidateId, latestResume?.id)

  useEffect(() => {
    if (!unauthorized && !resumesUnauthorized && !profileUnauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [
    logout,
    navigate,
    profileUnauthorized,
    resumesUnauthorized,
    unauthorized,
  ])

  if (loading) {
    return <LoadingState />
  }

  if (notFound) {
    return <NotFoundState />
  }

  if (error) {
    return <PageError message={error} onRetry={refresh} />
  }

  if (!candidate) {
    return <NotFoundState />
  }

  return (
    <div className="min-w-0">
      <Link
        to="/candidates"
        className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"
      >
        <span aria-hidden="true">←</span>
        Back to Candidates
      </Link>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-indigo-700">Candidate profile</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              {candidate.fullName}
            </h2>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-slate-600">
              <span>{candidate.email || 'No email provided'}</span>
              <span>{candidate.phone || 'No phone provided'}</span>
            </div>
          </div>
          <CandidateStatusBadge status={candidate.currentStatus} />
        </div>

        <div className="mt-6 grid gap-4 border-t border-slate-200 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <DetailItem label="Candidate ID" value={candidate.id} />
          <DetailItem label="Date added" value={formatCandidateDate(candidate.createdAt)} />
          <DetailItem label="Last updated" value={formatCandidateDate(candidate.updatedAt)} />
          <DetailItem label="Status" value={candidate.currentStatus} />
        </div>
      </section>

      <div className="mt-6">
        <ResumeSection
          resumes={resumes}
          loading={resumesLoading}
          error={resumesError}
          onRetry={refreshResumes}
          candidateId={candidateId}
          onUnauthorized={() => {
            logout()
            navigate('/login', { replace: true })
          }}
        />
      </div>

      <div className="mt-6">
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
        />
      </div>

      <div className="mt-6">
        <QuestionSetsSection
          candidateId={candidateId}
          candidateName={candidate.fullName}
          resumes={resumes}
        />
      </div>

      <div className="mt-6">
        <AssessmentsSection candidateId={candidateId} />
      </div>
    </div>
  )
}
