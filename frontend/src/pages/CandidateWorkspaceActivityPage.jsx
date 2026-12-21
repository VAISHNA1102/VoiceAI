import { useEffect, useMemo, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { fetchCandidateActivity } from '../services/candidates'
import { CANDIDATE_STATUS_LABELS } from '../utils/candidates'

const EVENT_PRESENTATION = {
  CANDIDATE_CREATED: { category: 'Candidate', title: 'Candidate created' },
  CANDIDATE_UPDATED: { category: 'Candidate', title: 'Candidate details updated' },
  CANDIDATE_STATUS_CHANGED: { category: 'Candidate', title: 'Candidate status changed' },
  RESUME_UPLOADED: { category: 'Resume', title: 'Resume uploaded' },
  RESUME_REPLACED: { category: 'Resume', title: 'Resume replaced' },
  RESUME_PARSING_COMPLETED: { category: 'Resume', title: 'Resume parsing completed' },
  RESUME_REVIEW_SAVED: { category: 'Resume', title: 'Resume review saved' },
  RESUME_CONFIRMED: { category: 'Resume', title: 'Resume confirmed' },
  QUESTION_SET_GENERATED: { category: 'Screening', title: 'Question set generated' },
  QUESTION_SET_UPDATED: { category: 'Screening', title: 'Screening questions updated' },
  SCREENING_QUESTION_DELETED: { category: 'Screening', title: 'Screening question deleted' },
  ASSESSMENT_CREATED: { category: 'Assessment', title: 'Assessment created' },
  ASSESSMENT_QUESTION_STATUS_CHANGED: { category: 'Assessment', title: 'Question status changed' },
  AUDIO_UPLOADED: { category: 'Audio', title: 'Interview audio uploaded' },
  TRANSCRIPTION_COMPLETED: { category: 'Audio', title: 'Transcription completed' },
  INTERVIEW_EXTRACTION_COMPLETED: { category: 'AI review', title: 'AI interview extraction completed' },
  INTERVIEW_REVIEW_SAVED: { category: 'AI review', title: 'HR review saved' },
  INTERVIEW_REVIEW_CONFIRMED: { category: 'AI review', title: 'HR review confirmed' },
}

const CATEGORY_STYLES = {
  Candidate: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Resume: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Screening: 'border-amber-200 bg-amber-50 text-amber-800',
  Assessment: 'border-sky-200 bg-sky-50 text-sky-700',
  Audio: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  'AI review': 'border-violet-200 bg-violet-50 text-violet-700',
  Historical: 'border-slate-200 bg-slate-100 text-slate-600',
}

function createEvent(id, timestamp, title, description, metadata = {}) {
  const date = new Date(timestamp)
  if (!timestamp || Number.isNaN(date.getTime())) {
    return null
  }

  return {
    id,
    date,
    title,
    description,
    metadata,
    actorName: 'Actor not recorded',
    category: 'Historical',
    source: 'legacy',
  }
}

function formatTimestamp(date) {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function getMetadataSummary(event) {
  const { metadata, eventType } = event

  if (eventType === 'CANDIDATE_STATUS_CHANGED'
      && metadata.previousStatus
      && metadata.newStatus) {
    const previous = CANDIDATE_STATUS_LABELS[metadata.previousStatus]
      || metadata.previousStatus
    const next = CANDIDATE_STATUS_LABELS[metadata.newStatus]
      || metadata.newStatus
    return `${previous} → ${next}`
  }

  if (eventType === 'ASSESSMENT_QUESTION_STATUS_CHANGED'
      && metadata.previousStatus
      && metadata.newStatus) {
    return `${metadata.previousStatus} → ${metadata.newStatus}`
  }

  if (['QUESTION_SET_GENERATED', 'ASSESSMENT_CREATED'].includes(eventType)
      && Number.isInteger(metadata.questionCount)) {
    return `${metadata.questionCount} question${metadata.questionCount === 1 ? '' : 's'}`
  }

  if (['RESUME_UPLOADED', 'RESUME_REPLACED'].includes(eventType)
      && Number.isInteger(metadata.version)) {
    return `Version ${metadata.version}`
  }

  if (eventType === 'INTERVIEW_EXTRACTION_COMPLETED'
      && Number.isInteger(metadata.answerCount)) {
    return `${metadata.answerCount} answer${metadata.answerCount === 1 ? '' : 's'} processed`
  }

  return ''
}

function LoadingState() {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500 shadow-sm">
      Loading candidate activity...
    </div>
  )
}

function isAlreadyRecorded(activities, eventType, metadataKey, id) {
  return activities.some((activity) => (
    activity.eventType === eventType
    && activity.metadata?.[metadataKey] === id
  ))
}

function getLegacyEvents({ resumes, profile, activities }) {
  const resumeEvents = resumes.flatMap((resume) => {
    const alreadyRecorded = activities.some((activity) => (
      ['RESUME_UPLOADED', 'RESUME_REPLACED'].includes(activity.eventType)
      && activity.metadata?.resumeId === resume.id
    ))
    if (alreadyRecorded) {
      return []
    }

    const description = [
      `Version ${resume.version}`,
      resume.originalFilename,
    ].filter(Boolean).join(' · ')

    return [
      createEvent(
        `legacy-resume-upload-${resume.id}`,
        resume.uploadedAt,
        'Resume uploaded',
        description,
        { resumeId: resume.id },
      ),
    ].filter(Boolean)
  })

  const profileResume = resumes.find((resume) => resume.id === profile?.resumeId)
  if (!profileResume || !profile) {
    return resumeEvents
  }

  const legacyProfileEvents = [
    !isAlreadyRecorded(
      activities,
      'RESUME_PARSING_COMPLETED',
      'resumeProfileId',
      profile.id,
    ) && createEvent(
      `legacy-profile-parsed-${profile.id}`,
      profile.processingStatus === 'COMPLETED' ? profile.processedAt : null,
      'Resume profile parsed',
      profileResume.originalFilename,
      { resumeProfileId: profile.id, resumeId: profileResume.id },
    ),
    !isAlreadyRecorded(
      activities,
      'RESUME_REVIEW_SAVED',
      'resumeProfileId',
      profile.id,
    ) && createEvent(
      `legacy-profile-reviewed-${profile.id}`,
      profile.reviewedAt,
      'Resume profile reviewed',
      profileResume.originalFilename,
      { resumeProfileId: profile.id, resumeId: profileResume.id },
    ),
    !isAlreadyRecorded(
      activities,
      'RESUME_CONFIRMED',
      'resumeProfileId',
      profile.id,
    ) && createEvent(
      `legacy-profile-confirmed-${profile.id}`,
      profile.confirmedAt,
      'Resume profile confirmed',
      profileResume.originalFilename,
      { resumeProfileId: profile.id, resumeId: profileResume.id },
    ),
  ].filter(Boolean)

  return [...resumeEvents, ...legacyProfileEvents]
}

export function CandidateWorkspaceActivityPage() {
  const { candidateId } = useParams()
  const {
    resumes = [],
    resumesError,
    refreshResumes,
    latestResume,
    profile,
    profileError,
    refreshProfile,
    activityRefreshVersion = 0,
  } = useOutletContext()
  const [activities, setActivities] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retryVersion, setRetryVersion] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    fetchCandidateActivity(candidateId, controller.signal)
      .then((result) => {
        setActivities(result)
        setError('')
      })
      .catch((requestError) => {
        if (requestError?.name !== 'CanceledError'
            && requestError?.name !== 'AbortError') {
          setError(
            requestError?.response?.data?.message
            || requestError?.message
            || 'Candidate activity could not be loaded.',
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      })

    return () => controller.abort()
  }, [activityRefreshVersion, candidateId, retryVersion])

  const events = useMemo(() => {
    const recordedActivities = activities || []
    const recordedEvents = recordedActivities.map((activity) => {
      const presentation = EVENT_PRESENTATION[activity.eventType]
        || { category: 'Activity', title: activity.eventType }

      return {
        id: activity.id,
        date: new Date(activity.createdAt),
        title: presentation.title,
        description: activity.description,
        category: presentation.category,
        actorName: activity.actorName,
        actorType: activity.actorType,
        metadata: activity.metadata || {},
        source: 'audit',
      }
    }).filter((event) => !Number.isNaN(event.date.getTime()))

    const legacyEvents = getLegacyEvents({
      resumes,
      profile,
      activities: recordedActivities,
    })

    return [...recordedEvents, ...legacyEvents]
      .sort((left, right) => right.date.getTime() - left.date.getTime())
  }, [activities, profile, resumes])

  if (loading && activities === null) {
    return <LoadingState />
  }

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="border-b border-slate-200 pb-4">
        <h2 className="text-xl font-semibold tracking-tight text-slate-950">
          Activity
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Recorded candidate actions appear here, with earlier resume timestamps
          clearly marked when their original source is available.
        </p>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p role="alert" className="text-sm text-rose-700">
            Candidate activity could not be loaded: {error}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              setError('')
              setRetryVersion((version) => version + 1)
            }}
            className="mt-3 rounded-xl border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-800 hover:bg-rose-100"
          >
            Retry activity
          </button>
        </div>
      )}

      {resumesError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p role="alert" className="text-sm text-amber-800">
            Earlier resume timestamps could not be loaded: {resumesError}
          </p>
          <button
            type="button"
            onClick={refreshResumes}
            className="mt-3 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100"
          >
            Retry resume history
          </button>
        </div>
      )}

      {profileError && latestResume && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p role="alert" className="text-sm text-amber-800">
            Earlier resume profile timestamps could not be loaded: {profileError}
          </p>
          <button
            type="button"
            onClick={refreshProfile}
            className="mt-3 rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100"
          >
            Retry profile history
          </button>
        </div>
      )}

      {events.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm font-semibold text-slate-900">
            No recorded activity available
          </p>
          <p className="mt-1 text-sm text-slate-500">
            New actions will be recorded from this point forward.
          </p>
        </div>
      ) : (
        <ol className="mt-6 border-l border-slate-200 pl-6">
          {events.map((event) => (
            <li
              key={event.id}
              className="relative pb-7 last:pb-0"
            >
              <span
                aria-hidden="true"
                className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-indigo-600 bg-white"
              />
              <div className="flex flex-wrap items-center gap-2">
                <time
                  dateTime={event.date.toISOString()}
                  className="text-xs font-medium text-slate-500"
                >
                  {formatTimestamp(event.date)}
                </time>
                <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${CATEGORY_STYLES[event.category] || 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                  {event.source === 'legacy' ? 'Historical' : event.category}
                </span>
              </div>
              <h3 className="mt-1 text-sm font-semibold text-slate-950">
                {event.title}
              </h3>
              {event.description && (
                <p className="mt-1 break-words text-sm text-slate-600">
                  {event.description}
                </p>
              )}
              {getMetadataSummary(event) && (
                <p className="mt-1 text-xs text-slate-500">
                  {getMetadataSummary(event)}
                </p>
              )}
              <p className="mt-1 text-xs text-slate-500">
                {event.source === 'legacy'
                  ? 'Actor not recorded'
                  : event.actorType === 'SYSTEM'
                    ? 'System'
                    : event.actorName}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
