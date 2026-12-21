import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useAssessmentAudio } from '../../hooks/useAssessmentAudio'
import { fetchAssessment } from '../../services/assessments'
import {
  confirmAssessmentAudioExtraction,
  downloadAssessmentAudio,
  fetchAssessmentAudioExtraction,
  fetchAssessmentAudioTranscription,
  saveAssessmentAudioExtractionReview,
  startAssessmentAudioExtraction,
  transcribeAssessmentAudio,
} from '../../services/assessment-audio'
import { formatCandidateDate } from '../../utils/candidates'

const MAX_AUDIO_SIZE = 125 * 1024 * 1024
const MAX_AUDIO_DURATION_SECONDS = 10 * 60
const TRANSCRIPTION_POLL_INTERVAL_MS = 3000
const INTERVIEW_EXTRACTION_POLL_INTERVAL_MS = 3000
const AUDIO_TYPES = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/webm': 'webm',
}

function normalizeMimeType(type) {
  return typeof type === 'string'
    ? type.toLowerCase().split(';')[0].trim()
    : ''
}

function formatAudioDuration(seconds) {
  const wholeSeconds = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(wholeSeconds / 60)
  const remainingSeconds = wholeSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

function getAudioFileDuration(file) {
  return new Promise((resolve, reject) => {
    const audio = new Audio()
    const objectUrl = URL.createObjectURL(file)
    let timeoutId
    let settled = false

    function cleanup() {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      audio.removeEventListener('loadedmetadata', handleMetadata)
      audio.removeEventListener('error', handleError)
      audio.pause()
      audio.removeAttribute('src')
      URL.revokeObjectURL(objectUrl)
    }

    function handleMetadata() {
      const { duration } = audio
      cleanup()
      if (Number.isFinite(duration) && duration > 0) {
        resolve(duration)
      } else {
        reject(new Error('Audio duration could not be determined.'))
      }
    }

    function handleError() {
      cleanup()
      reject(new Error('Audio duration could not be determined.'))
    }

    audio.preload = 'metadata'
    audio.addEventListener('loadedmetadata', handleMetadata, { once: true })
    audio.addEventListener('error', handleError, { once: true })
    timeoutId = window.setTimeout(handleError, 15000)
    audio.src = objectUrl
    audio.load()
  })
}

function validateAudioFile(file, durationSeconds) {
  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedExtension = AUDIO_TYPES[normalizeMimeType(file.type)]

  if (!expectedExtension || extension !== expectedExtension) {
    return 'Use an MP3, WAV, M4A or WebM file.'
  }

  if (file.size > MAX_AUDIO_SIZE) {
    return 'Audio must be 125 MiB or smaller.'
  }

  if (
    durationSeconds !== undefined
    && durationSeconds > MAX_AUDIO_DURATION_SECONDS
  ) {
    return 'Audio must be 10 minutes or shorter.'
  }

  return ''
}

function formatFileSize(fileSize) {
  if (!Number.isFinite(fileSize)) {
    return '—'
  }

  if (fileSize < 1024 * 1024) {
    return `${(fileSize / 1024).toFixed(1)} KB`
  }

  return `${(fileSize / (1024 * 1024)).toFixed(1)} MB`
}

function getRecordingMimeType() {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/wav',
  ]

  if (typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }

  return candidates.find((type) =>
    window.MediaRecorder.isTypeSupported(type)
  ) || ''
}

function getRecordingFile(blob) {
  const mimeType = normalizeMimeType(blob.type)
  const extension = AUDIO_TYPES[mimeType]
  if (!extension) {
    throw new Error('The browser produced an unsupported audio format.')
  }

  return new File(
    [blob],
    `recording-${Date.now()}.${extension}`,
    { type: mimeType },
  )
}

function getTranscriptionErrorMessage(error) {
  return error?.response?.data?.message
    || error?.message
    || 'The transcription request failed. Please try again.'
}

function getTranscriptionFailureMessage(errorCode) {
  const messages = {
    TRANSCRIPTION_TIMEOUT: 'Transcription timed out. You can retry.',
    TRANSCRIPTION_RATE_LIMITED: 'Transcription is temporarily rate limited. Try again later.',
    TRANSCRIPTION_UNAVAILABLE: 'The transcription service is unavailable. You can retry later.',
    TRANSCRIPTION_INVALID_OUTPUT: 'The transcription service returned an invalid result.',
    TRANSCRIPTION_FAILED: 'Transcription failed. You can retry.',
  }

  return messages[errorCode] || 'Transcription failed. You can retry.'
}

function getInterviewExtractionErrorMessage(error) {
  const messages = {
    INTERVIEW_EXTRACTION_TIMEOUT: 'Interview extraction timed out. You can retry.',
    INTERVIEW_EXTRACTION_RATE_LIMITED: 'Interview extraction is temporarily rate limited. Try again later.',
    INTERVIEW_EXTRACTION_UNAVAILABLE: 'Interview extraction is unavailable. Try again later.',
    INTERVIEW_EXTRACTION_INVALID_OUTPUT: 'The extraction service returned invalid data.',
    INTERVIEW_EXTRACTION_FAILED: 'Interview extraction failed. You can retry.',
    INTERVIEW_TRANSCRIPT_NOT_READY: 'A completed transcription is required before extraction.',
  }

  const code = error?.response?.data?.code
  return messages[code]
    || error?.response?.data?.message
    || error?.message
    || 'The interview extraction request failed.'
}

function createInterviewReviewDraft(extraction) {
  const source = extraction?.reviewed || extraction?.proposed
  if (!source) {
    return null
  }

  return {
    candidateDetails: { ...source.candidateDetails },
    answers: source.answers.map((answer) => ({ ...answer })),
    hrFeedback: source.hrFeedback ? { ...source.hrFeedback } : null,
    overallRating: source.overallRating ? { ...source.overallRating } : null,
  }
}

function buildInterviewReviewUpdates(draft, persisted, preparedQuestions) {
  const candidateDetails = {}
  for (const field of ['fullName', 'email', 'phone']) {
    const value = typeof draft.candidateDetails[field] === 'string'
      ? draft.candidateDetails[field].trim()
      : ''
    const previousValue = persisted.candidateDetails[field]
    if (!value) {
      if (typeof previousValue === 'string' && previousValue.trim()) {
        throw new Error('Existing candidate details cannot be cleared by the review API.')
      }
      continue
    }
    candidateDetails[field] = value
  }

  const matchedQuestionIds = new Set()
  const answers = draft.answers.map((answer) => {
    const answerText = typeof answer.answerText === 'string'
      ? answer.answerText.trim()
      : ''
    if (!answerText) {
      throw new Error('Every answer must contain answer text.')
    }

    let assessmentQuestionId = null
    let questionText = typeof answer.questionText === 'string'
      ? answer.questionText.trim() || null
      : null
    if (answer.matchStatus === 'MATCHED') {
      const preparedQuestion = preparedQuestions.find(
        (question) => question.id === answer.assessmentQuestionId,
      )
      if (!preparedQuestion) {
        throw new Error('A matched answer must reference a prepared question from this assessment.')
      }
      if (matchedQuestionIds.has(preparedQuestion.id)) {
        throw new Error('A prepared question can only be matched to one answer.')
      }
      matchedQuestionIds.add(preparedQuestion.id)
      assessmentQuestionId = preparedQuestion.id
      questionText = preparedQuestion.questionText
    }

    return {
      assessmentQuestionId,
      matchStatus: answer.matchStatus,
      questionText,
      answerText,
      evidence: typeof answer.evidence === 'string'
        ? answer.evidence.trim() || null
        : null,
    }
  })

  let hrFeedback = null
  if (draft.hrFeedback) {
    const text = typeof draft.hrFeedback.text === 'string'
      ? draft.hrFeedback.text.trim()
      : ''
    if (!text) {
      throw new Error('HR feedback must contain text or be removed.')
    }
    hrFeedback = {
      text,
      evidence: typeof draft.hrFeedback.evidence === 'string'
        ? draft.hrFeedback.evidence.trim() || null
        : null,
    }
  }

  let overallRating = null
  if (draft.overallRating) {
    const score = Number(draft.overallRating.score)
    if (!Number.isInteger(score) || score < 1 || score > 10) {
      throw new Error('Overall rating must be a whole number from 1 to 10.')
    }
    overallRating = {
      score,
      reason: typeof draft.overallRating.reason === 'string'
        ? draft.overallRating.reason.trim() || null
        : null,
      evidence: typeof draft.overallRating.evidence === 'string'
        ? draft.overallRating.evidence.trim() || null
        : null,
    }
  }

  return {
    candidateDetails,
    answers,
    hrFeedback,
    overallRating,
  }
}

function InterviewExtractionPanel({
  candidateId,
  assessmentId,
  audioId,
  onUnauthorized,
  preparedQuestions,
  preparedQuestionsError,
  preparedQuestionsLoading,
}) {
  const [extraction, setExtraction] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [reviewBusy, setReviewBusy] = useState(false)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmationNeedsRefresh, setConfirmationNeedsRefresh] = useState(false)
  const [reviewDraft, setReviewDraft] = useState(null)
  const [reviewDirty, setReviewDirty] = useState(false)

  const loadExtraction = useCallback(async ({ signal, quiet = false } = {}) => {
    if (!quiet) {
      setLoading(true)
      setLoadError('')
    }

    try {
      const result = await fetchAssessmentAudioExtraction({
        candidateId,
        assessmentId,
        audioId,
        signal,
      })
      if (signal?.aborted) {
        return null
      }
      setExtraction(result)
      setConfirmationNeedsRefresh(false)
      setLoadError('')
      return result
    } catch (requestError) {
      if (signal?.aborted || requestError?.code === 'ERR_CANCELED') {
        return null
      }
      if (requestError?.response?.status === 404) {
        setExtraction(null)
        setConfirmationNeedsRefresh(false)
        setLoadError('')
        return null
      }
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setLoadError(getInterviewExtractionErrorMessage(requestError))
      return null
    } finally {
      if (!quiet && !signal?.aborted) {
        setLoading(false)
      }
    }
  }, [assessmentId, audioId, candidateId, onUnauthorized])

  useEffect(() => {
    const controller = new AbortController()
    loadExtraction({ signal: controller.signal })

    return () => controller.abort()
  }, [loadExtraction])

  useEffect(() => {
    if (extraction?.status !== 'PROCESSING') {
      return undefined
    }

    const controller = new AbortController()
    const timer = window.setTimeout(
      () => loadExtraction({ signal: controller.signal, quiet: true }),
      INTERVIEW_EXTRACTION_POLL_INTERVAL_MS,
    )

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [extraction, loadExtraction])

  useEffect(() => {
    setReviewDraft(createInterviewReviewDraft(extraction))
    setReviewDirty(false)
  }, [extraction])

  async function handleStartExtraction() {
    if (
      loading
      || actionBusy
      || !['PENDING', 'FAILED', undefined].includes(extraction?.status)
    ) {
      return
    }

    setActionBusy(true)
    setActionError('')
    try {
      const result = await startAssessmentAudioExtraction({
        candidateId,
        assessmentId,
        audioId,
      })
      setExtraction(result)
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setActionError(getInterviewExtractionErrorMessage(requestError))
      await loadExtraction({ quiet: true })
    } finally {
      setActionBusy(false)
    }
  }

  function updateReviewDraft(update) {
    setActionError('')
    setReviewDraft((current) => update(current))
    setReviewDirty(true)
  }

  async function handleSaveReview() {
    if (
      !reviewDraft
      || !extraction?.proposed
      || reviewBusy
      || confirmBusy
      || extraction.confirmedAt
    ) {
      return
    }

    setReviewBusy(true)
    setActionError('')
    try {
      const updates = buildInterviewReviewUpdates(
        reviewDraft,
        extraction.reviewed || extraction.proposed,
        preparedQuestions,
      )
      const result = await saveAssessmentAudioExtractionReview({
        candidateId,
        assessmentId,
        audioId,
        updates,
      })
      setExtraction(result)
      if (!result.reviewedAt || !result.reviewed) {
        setActionError('The review was not confirmed as saved. Refresh the extraction status.')
      }
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setActionError(getInterviewExtractionErrorMessage(requestError))
    } finally {
      setReviewBusy(false)
    }
  }

  async function handleConfirmExtraction() {
    if (
      !extraction?.reviewedAt
      || !extraction.reviewed
      || reviewDirty
      || extraction.confirmedAt
      || confirmationNeedsRefresh
      || confirmBusy
    ) {
      return
    }

    setConfirmBusy(true)
    setActionError('')
    try {
      const result = await confirmAssessmentAudioExtraction({
        candidateId,
        assessmentId,
        audioId,
      })
      setExtraction(result)
      if (!result.confirmedAt) {
        setConfirmationNeedsRefresh(true)
        setActionError('The response did not confirm this extraction. Refresh its status before continuing.')
      } else {
        setConfirmationNeedsRefresh(false)
      }
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setActionError(getInterviewExtractionErrorMessage(requestError))
      await loadExtraction({ quiet: true })
    } finally {
      setConfirmBusy(false)
    }
  }

  function updateCandidateDetail(field, value) {
    updateReviewDraft((current) => ({
      ...current,
      candidateDetails: {
        ...current.candidateDetails,
        [field]: value,
      },
    }))
  }

  function updateAnswer(index, updates) {
    updateReviewDraft((current) => ({
      ...current,
      answers: current.answers.map((answer, answerIndex) =>
        answerIndex === index ? { ...answer, ...updates } : answer
      ),
    }))
  }

  const extractionBusy = actionBusy || extraction?.status === 'PROCESSING'
  const currentReview = extraction?.reviewed || extraction?.proposed
  const canConfirm = Boolean(
    extraction?.reviewedAt
    && extraction.reviewed
    && !reviewDirty
    && !extraction.confirmedAt
    && !confirmationNeedsRefresh,
  )

  return (
    <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Interview details</h4>
          <p className="mt-1 text-sm text-slate-600">
            {loading
              ? 'Checking extraction status...'
              : extractionBusy
                ? 'Extracting interview details...'
                : extraction?.confirmedAt
                  ? 'Confirmed'
                  : extraction?.reviewedAt
                    ? 'HR review saved'
                    : extraction?.status === 'COMPLETED'
                      ? 'Extraction completed · HR review required'
                      : extraction?.status === 'FAILED'
                        ? 'Extraction failed'
                        : extraction?.status === 'PENDING'
                          ? 'Extraction pending'
                          : 'Not started'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(!extraction || ['PENDING', 'FAILED'].includes(extraction.status)) && (
            <button
              type="button"
              onClick={handleStartExtraction}
              disabled={loading || actionBusy}
              className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {actionBusy
                ? 'Extracting...'
                : extraction?.status === 'FAILED'
                  ? 'Retry Extraction'
                  : 'Extract Interview Details'}
            </button>
          )}
          <button
            type="button"
            onClick={() => loadExtraction()}
            disabled={loading || actionBusy || reviewBusy || confirmBusy}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-60"
          >
            {loading ? 'Refreshing...' : 'Refresh Extraction'}
          </button>
        </div>
      </div>

      {loadError && (
        <p role="alert" className="mt-3 text-sm text-rose-700">{loadError}</p>
      )}
      {actionError && (
        <p role="alert" className="mt-3 text-sm text-rose-700">{actionError}</p>
      )}
      {extraction?.status === 'FAILED' && (
        <p className="mt-3 text-sm text-rose-700">
          {getInterviewExtractionErrorMessage({
            response: { data: { code: extraction.errorCode } },
          })}
        </p>
      )}
      {preparedQuestionsError && (
        <p role="alert" className="mt-3 text-sm text-amber-700">
          Prepared questions could not be loaded. Existing extraction data can still be reviewed, but question matches cannot be changed.
        </p>
      )}
      {extraction?.status === 'COMPLETED' && currentReview && reviewDraft && (
        <div className="mt-4 space-y-4">
          <fieldset
            disabled={Boolean(extraction.confirmedAt) || reviewBusy || confirmBusy}
            className="space-y-4 disabled:opacity-80"
          >
            <legend className="sr-only">Review extracted interview details</legend>
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h5 className="text-sm font-semibold text-slate-900">Candidate details</h5>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {[
                  ['fullName', 'Full name'],
                  ['email', 'Email'],
                  ['phone', 'Phone'],
                ].map(([field, label]) => (
                  <label key={field} className="block text-xs font-medium text-slate-600">
                    {label}
                    <input
                      type={field === 'email' ? 'email' : 'text'}
                      value={reviewDraft.candidateDetails[field] || ''}
                      maxLength={field === 'fullName' ? 200 : field === 'email' ? 254 : 40}
                      onChange={(event) => updateCandidateDetail(field, event.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                    />
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Existing candidate details cannot be cleared through this review API.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <h5 className="text-sm font-semibold text-slate-900">Question and answer pairs</h5>
              {reviewDraft.answers.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No interviewer question-answer pairs were extracted. No pairs are added automatically.
                </p>
              ) : (
                <div className="mt-3 space-y-4">
                  {reviewDraft.answers.map((answer, index) => {
                    const matchedQuestion = answer.matchStatus === 'MATCHED'
                      ? preparedQuestions.find(
                        (question) => question.id === answer.assessmentQuestionId,
                      )
                      : null

                    return (
                    <article key={`${answer.assessmentQuestionId || 'unmatched'}-${index}`} className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Answer {index + 1}
                      </p>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-medium text-slate-600">
                          Match status
                          <select
                            value={answer.matchStatus}
                            onChange={(event) => {
                              const matchStatus = event.target.value
                              updateAnswer(index, {
                                matchStatus,
                                assessmentQuestionId: matchStatus === 'MATCHED'
                                  ? answer.assessmentQuestionId
                                  : null,
                              })
                            }}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                          >
                            {answer.matchStatus === 'MATCHED' && (
                              <option value="MATCHED">Matched</option>
                            )}
                            <option value="UNCERTAIN">Uncertain</option>
                            <option value="UNMATCHED">Unmatched</option>
                          </select>
                        </label>
                        <label className="block text-xs font-medium text-slate-600">
                          Prepared question
                          <select
                            value={answer.matchStatus === 'MATCHED'
                              ? answer.assessmentQuestionId || ''
                              : ''}
                            disabled={preparedQuestionsLoading || Boolean(preparedQuestionsError)}
                            onChange={(event) => {
                              const question = preparedQuestions.find(
                                (item) => item.id === event.target.value,
                              )
                              updateAnswer(index, question
                                ? {
                                  assessmentQuestionId: question.id,
                                  matchStatus: 'MATCHED',
                                  questionText: question.questionText,
                                }
                                : {
                                  assessmentQuestionId: null,
                                  matchStatus: answer.matchStatus === 'MATCHED'
                                    ? 'UNCERTAIN'
                                    : answer.matchStatus,
                                })
                            }}
                            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 disabled:bg-slate-100"
                          >
                            <option value="">No prepared question match</option>
                            {preparedQuestions.map((question) => {
                              const usedElsewhere = reviewDraft.answers.some(
                                (other, otherIndex) => otherIndex !== index
                                  && other.matchStatus === 'MATCHED'
                                  && other.assessmentQuestionId === question.id,
                              )
                              return (
                                <option
                                  key={question.id}
                                  value={question.id}
                                  disabled={usedElsewhere}
                                >
                                  {question.questionText}
                                </option>
                              )
                            })}
                          </select>
                        </label>
                      </div>
                      {Array.isArray(matchedQuestion?.keyPointsToListenFor)
                        && matchedQuestion.keyPointsToListenFor.length > 0 && (
                        <div className="mt-3 rounded-lg bg-indigo-50/70 px-3 py-2.5">
                          <p className="text-xs font-semibold text-indigo-900">
                            HR key points to listen for
                          </p>
                          <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-slate-700">
                            {matchedQuestion.keyPointsToListenFor.map((point, pointIndex) => (
                              <li key={`${matchedQuestion.id}-key-point-${pointIndex}`}>
                                {point}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <label className="mt-3 block text-xs font-medium text-slate-600">
                        Question wording
                        <input
                          type="text"
                          value={answer.questionText || ''}
                          disabled={answer.matchStatus === 'MATCHED'}
                          onChange={(event) => updateAnswer(index, {
                            questionText: event.target.value || null,
                          })}
                          maxLength={2000}
                          className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900 disabled:bg-slate-100"
                        />
                      </label>
                      <label className="mt-3 block text-xs font-medium text-slate-600">
                        Answer
                        <textarea
                          value={answer.answerText || ''}
                          onChange={(event) => updateAnswer(index, {
                            answerText: event.target.value,
                          })}
                          rows={3}
                          maxLength={6000}
                          className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                        />
                      </label>
                      <label className="mt-3 block text-xs font-medium text-slate-600">
                        Transcript evidence
                        <textarea
                          value={answer.evidence || ''}
                          onChange={(event) => updateAnswer(index, {
                            evidence: event.target.value,
                          })}
                          rows={2}
                          maxLength={6000}
                          className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                        />
                      </label>
                    </article>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-sm font-semibold text-slate-900">HR feedback</h5>
                  {reviewDraft.hrFeedback ? (
                    <button
                      type="button"
                      onClick={() => updateReviewDraft((current) => ({
                        ...current,
                        hrFeedback: null,
                      }))}
                      className="text-xs font-semibold text-rose-700"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateReviewDraft((current) => ({
                        ...current,
                        hrFeedback: { text: '', evidence: '' },
                      }))}
                      className="text-xs font-semibold text-indigo-700"
                    >
                      Add feedback
                    </button>
                  )}
                </div>
                {reviewDraft.hrFeedback && (
                  <>
                    <label className="mt-3 block text-xs font-medium text-slate-600">
                      Feedback
                      <textarea
                        value={reviewDraft.hrFeedback.text || ''}
                        onChange={(event) => updateReviewDraft((current) => ({
                          ...current,
                          hrFeedback: { ...current.hrFeedback, text: event.target.value },
                        }))}
                        rows={3}
                        maxLength={5000}
                        className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                      />
                    </label>
                    <label className="mt-3 block text-xs font-medium text-slate-600">
                      Evidence
                      <textarea
                        value={reviewDraft.hrFeedback.evidence || ''}
                        onChange={(event) => updateReviewDraft((current) => ({
                          ...current,
                          hrFeedback: { ...current.hrFeedback, evidence: event.target.value },
                        }))}
                        rows={2}
                        maxLength={6000}
                        className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                      />
                    </label>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <h5 className="text-sm font-semibold text-slate-900">Overall rating</h5>
                  {reviewDraft.overallRating ? (
                    <button
                      type="button"
                      onClick={() => updateReviewDraft((current) => ({
                        ...current,
                        overallRating: null,
                      }))}
                      className="text-xs font-semibold text-rose-700"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => updateReviewDraft((current) => ({
                        ...current,
                        overallRating: { score: '', reason: '', evidence: '' },
                      }))}
                      className="text-xs font-semibold text-indigo-700"
                    >
                      Add rating
                    </button>
                  )}
                </div>
                {reviewDraft.overallRating && (
                  <>
                    <label className="mt-3 block text-xs font-medium text-slate-600">
                      Score (1–10)
                      <input
                        type="number"
                        min="1"
                        max="10"
                        step="1"
                        value={reviewDraft.overallRating.score ?? ''}
                        onChange={(event) => updateReviewDraft((current) => ({
                          ...current,
                          overallRating: { ...current.overallRating, score: event.target.value },
                        }))}
                        className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-900"
                      />
                    </label>
                    <label className="mt-3 block text-xs font-medium text-slate-600">
                      Reason
                      <textarea
                        value={reviewDraft.overallRating.reason || ''}
                        onChange={(event) => updateReviewDraft((current) => ({
                          ...current,
                          overallRating: { ...current.overallRating, reason: event.target.value },
                        }))}
                        rows={2}
                        maxLength={2000}
                        className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                      />
                    </label>
                    <label className="mt-3 block text-xs font-medium text-slate-600">
                      Evidence
                      <textarea
                        value={reviewDraft.overallRating.evidence || ''}
                        onChange={(event) => updateReviewDraft((current) => ({
                          ...current,
                          overallRating: { ...current.overallRating, evidence: event.target.value },
                        }))}
                        rows={2}
                        maxLength={6000}
                        className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900"
                      />
                    </label>
                  </>
                )}
              </div>
            </div>
          </fieldset>

          {extraction.confirmedAt ? (
            <p role="status" className="text-sm font-semibold text-emerald-700">
              Confirmed on {formatCandidateDate(extraction.confirmedAt)}. This review is locked.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSaveReview}
                disabled={
                  reviewBusy
                  || confirmBusy
                  || preparedQuestionsLoading
                  || (Boolean(extraction.reviewedAt) && !reviewDirty)
                }
                className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                {reviewBusy ? 'Saving review...' : 'Save HR Review'}
              </button>
              {canConfirm && (
                <button
                  type="button"
                  onClick={handleConfirmExtraction}
                  disabled={confirmBusy || reviewBusy}
                  className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {confirmBusy ? 'Confirming...' : 'Confirm Assessment'}
                </button>
              )}
              {extraction.reviewedAt && !reviewDirty && (
                <span className="text-xs text-emerald-700">Review saved</span>
              )}
            </div>
          )}
        </div>
      )}
      {extraction?.status === 'COMPLETED' && !currentReview && (
        <p className="mt-3 text-sm text-slate-600">
          Extraction completed without reviewable interview details.
        </p>
      )}
    </section>
  )
}

function AudioHistoryItem({
  candidateId,
  assessmentId,
  audioNote,
  onUnauthorized,
  preparedQuestions,
  preparedQuestionsError,
  preparedQuestionsLoading,
}) {
  const [objectUrl, setObjectUrl] = useState('')
  const [loadError, setLoadError] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [transcription, setTranscription] = useState(null)
  const [transcriptionLoading, setTranscriptionLoading] = useState(true)
  const [transcribing, setTranscribing] = useState(false)
  const [transcriptionLoadError, setTranscriptionLoadError] = useState('')
  const [transcriptionActionError, setTranscriptionActionError] = useState('')

  const loadTranscription = useCallback(async ({ signal, quiet = false } = {}) => {
    if (!quiet) {
      setTranscriptionLoading(true)
      setTranscriptionLoadError('')
    }

    try {
      const result = await fetchAssessmentAudioTranscription({
        candidateId,
        assessmentId,
        audioId: audioNote.id,
        signal,
      })
      if (signal?.aborted) {
        return null
      }

      setTranscription(result)
      setTranscriptionLoadError('')
      return result
    } catch (requestError) {
      if (signal?.aborted || requestError?.code === 'ERR_CANCELED') {
        return null
      }
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setTranscriptionLoadError(getTranscriptionErrorMessage(requestError))
      return null
    } finally {
      if (!quiet && !signal?.aborted) {
        setTranscriptionLoading(false)
      }
    }
  }, [assessmentId, audioNote.id, candidateId, onUnauthorized])

  useEffect(() => {
    const controller = new AbortController()
    loadTranscription({ signal: controller.signal })

    return () => controller.abort()
  }, [loadTranscription])

  useEffect(() => {
    if (transcription?.status !== 'PROCESSING') {
      return undefined
    }

    const controller = new AbortController()
    const timer = window.setTimeout(
      () => loadTranscription({ signal: controller.signal, quiet: true }),
      TRANSCRIPTION_POLL_INTERVAL_MS,
    )

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [loadTranscription, transcription])

  async function handleTranscribe() {
    if (
      transcribing
      || !transcription
      || !['PENDING', 'FAILED'].includes(transcription.status)
    ) {
      return
    }

    setTranscribing(true)
    setTranscriptionActionError('')
    try {
      const result = await transcribeAssessmentAudio({
        candidateId,
        assessmentId,
        audioId: audioNote.id,
      })
      setTranscription(result)
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        onUnauthorized()
      }
      setTranscriptionActionError(getTranscriptionErrorMessage(requestError))
      await loadTranscription({ quiet: true })
    } finally {
      setTranscribing(false)
    }
  }

  useEffect(() => {
    let active = true
    let createdUrl = ''

    async function loadPlayback() {
      try {
        const result = await downloadAssessmentAudio({
          candidateId,
          assessmentId,
          audioId: audioNote.id,
        })
        if (!active) {
          return
        }
        createdUrl = URL.createObjectURL(result.blob)
        setObjectUrl(createdUrl)
      } catch {
        if (active) {
          setLoadError('Playback unavailable.')
        }
      }
    }

    loadPlayback()
    return () => {
      active = false
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [assessmentId, audioNote.id, candidateId])

  async function handleDownload() {
    setDownloading(true)
    try {
      const result = await downloadAssessmentAudio({
        candidateId,
        assessmentId,
        audioId: audioNote.id,
      })
      const url = URL.createObjectURL(result.blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      setLoadError('Download failed.')
    } finally {
      setDownloading(false)
    }
  }

  const transcriptReady = transcription?.status === 'COMPLETED'
    && typeof transcription.transcript === 'string'
    && transcription.transcript.trim().length > 0

  return (
    <article className="px-5 py-5 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-slate-950">
            {audioNote.originalFilename}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span>{formatFileSize(audioNote.fileSize)}</span>
            <span>Uploaded {formatCandidateDate(audioNote.uploadedAt)}</span>
            {audioNote.transcriptionStatus && (
              <span>{audioNote.transcriptionStatus}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {downloading ? 'Downloading...' : 'Download'}
        </button>
      </div>
      {objectUrl ? (
        <audio controls preload="metadata" src={objectUrl} className="mt-4 w-full">
          Your browser does not support audio playback.
        </audio>
      ) : loadError ? (
        <p className="mt-3 text-xs text-slate-500">{loadError}</p>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Loading playback...</p>
      )}

      <section className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h4 className="text-sm font-semibold text-slate-900">Transcription</h4>
            <p className="mt-1 text-sm text-slate-600">
              {transcribing || transcription?.status === 'PROCESSING'
                ? 'Processing transcription...'
                : transcriptionLoading
                  ? 'Checking transcription status...'
                  : transcription?.status === 'COMPLETED'
                    ? 'Completed'
                    : transcription?.status === 'FAILED'
                      ? 'Failed'
                      : transcription?.status === 'PENDING'
                        ? 'Not started'
                        : 'Status unavailable'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {transcription && ['PENDING', 'FAILED'].includes(transcription.status) && (
              <button
                type="button"
                onClick={handleTranscribe}
                disabled={transcriptionLoading || transcribing}
                className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
              >
                {transcribing
                  ? 'Transcribing...'
                  : transcription.status === 'FAILED'
                    ? 'Retry Transcription'
                    : 'Transcribe Audio'}
              </button>
            )}
            <button
              type="button"
              onClick={() => loadTranscription()}
              disabled={transcriptionLoading || transcribing}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-white disabled:opacity-60"
            >
              {transcriptionLoading ? 'Refreshing...' : 'Refresh Status'}
            </button>
          </div>
        </div>

        {transcriptionLoadError && (
          <p role="alert" className="mt-3 text-sm text-rose-700">
            {transcriptionLoadError}
          </p>
        )}
        {transcriptionActionError && (
          <p role="alert" className="mt-3 text-sm text-rose-700">
            {transcriptionActionError}
          </p>
        )}
        {transcription?.status === 'FAILED' && (
          <p className="mt-3 text-sm text-rose-700">
            {getTranscriptionFailureMessage(transcription.errorCode)}
          </p>
        )}
        {transcription?.status === 'COMPLETED' && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Transcript
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-800">
              {transcription.transcript}
            </p>
          </div>
        )}
      </section>
      {transcriptReady && (
        <InterviewExtractionPanel
          candidateId={candidateId}
          assessmentId={assessmentId}
          audioId={audioNote.id}
          onUnauthorized={onUnauthorized}
          preparedQuestions={preparedQuestions}
          preparedQuestionsError={preparedQuestionsError}
          preparedQuestionsLoading={preparedQuestionsLoading}
        />
      )}
    </article>
  )
}

function BrowserRecorder({ onRecorded, uploadBusy, isActive = true }) {
  const [status, setStatus] = useState('idle')
  const [seconds, setSeconds] = useState(0)
  const [recordedFile, setRecordedFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [error, setError] = useState('')
  const mediaRecorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const timerRef = useRef(null)
  const maxDurationTimerRef = useRef(null)
  const recordingStartedAtRef = useRef(null)
  const recordingStoppedAtRef = useRef(null)
  const recordedDurationSecondsRef = useRef(0)
  const cancelledRef = useRef(false)
  const recordingRequestRef = useRef(0)

  useEffect(() => {
    return () => {
      cancelledRef.current = true
      stopTimer()
      const mediaRecorder = mediaRecorderRef.current
      if (mediaRecorder?.state === 'recording') {
        mediaRecorder.stop()
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl)
      }
    }
  }, [previewUrl])

  useEffect(() => {
    if (isActive || status === 'idle' || status === 'stopped') {
      return
    }

    if (status === 'recording') {
      const mediaRecorder = mediaRecorderRef.current
      if (mediaRecorder?.state === 'recording') {
        recordingStoppedAtRef.current = performance.now()
        stopTimer()
        mediaRecorder.stop()
      }
    } else if (status === 'requesting') {
      recordingRequestRef.current += 1
      cancelledRef.current = true
      window.clearInterval(timerRef.current)
      setStatus('idle')
    }
  }, [isActive, status])

  function stopTracks() {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
  }

  function stopTimer() {
    window.clearInterval(timerRef.current)
    timerRef.current = null
    window.clearTimeout(maxDurationTimerRef.current)
    maxDurationTimerRef.current = null
  }

  async function startRecording() {
    const requestId = recordingRequestRef.current + 1
    recordingRequestRef.current = requestId
    cancelledRef.current = false
    setError('')
    setRecordedFile(null)
    setSeconds(0)
    recordedDurationSecondsRef.current = 0

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError('Audio recording is not supported by this browser.')
      return
    }

    const mimeType = getRecordingMimeType()
    if (!mimeType) {
      setError('This browser does not offer a supported audio format.')
      return
    }

    setStatus('requesting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (cancelledRef.current || requestId !== recordingRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        setStatus('idle')
        return
      }
      streamRef.current = stream
      chunksRef.current = []

      const mediaRecorder = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mediaRecorder
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data)
        }
      }
      mediaRecorder.onstop = () => {
        stopTimer()
        stopTracks()
        const stoppedAt = recordingStoppedAtRef.current ?? performance.now()
        recordedDurationSecondsRef.current = recordingStartedAtRef.current === null
          ? 0
          : Math.max(0, (stoppedAt - recordingStartedAtRef.current) / 1000)
        recordingStartedAtRef.current = null
        recordingStoppedAtRef.current = null
        setSeconds(Math.min(
          Math.floor(recordedDurationSecondsRef.current),
          MAX_AUDIO_DURATION_SECONDS,
        ))
        if (cancelledRef.current) {
          setStatus('idle')
          return
        }

        try {
          const blob = new Blob(chunksRef.current, {
            type: mediaRecorder.mimeType || mimeType,
          })
          if (blob.size === 0) {
            throw new Error('No audio was captured. Please record again.')
          }
          const file = getRecordingFile(blob)
          setRecordedFile(file)
          setPreviewUrl((current) => {
            if (current) {
              URL.revokeObjectURL(current)
            }
            return URL.createObjectURL(blob)
          })
          setStatus('stopped')
        } catch (recordingError) {
          setError(recordingError.message)
          setStatus('idle')
        }
      }
      mediaRecorder.onerror = () => {
        setError('Recording failed. Please try again.')
        setStatus('idle')
        stopTimer()
        stopTracks()
        recordingStartedAtRef.current = null
        recordingStoppedAtRef.current = null
      }

      mediaRecorder.start()
      recordingStartedAtRef.current = performance.now()
      setStatus('recording')
      timerRef.current = window.setInterval(() => {
        const startedAt = recordingStartedAtRef.current
        if (startedAt === null) return

        const elapsedSeconds = (performance.now() - startedAt) / 1000
        setSeconds(Math.min(
          Math.floor(elapsedSeconds),
          MAX_AUDIO_DURATION_SECONDS,
        ))
        if (elapsedSeconds >= MAX_AUDIO_DURATION_SECONDS) {
          stopRecording()
        }
      }, 250)
      maxDurationTimerRef.current = window.setTimeout(
        stopRecording,
        MAX_AUDIO_DURATION_SECONDS * 1000,
      )
    } catch (permissionError) {
      setStatus('idle')
      if (permissionError?.name === 'NotAllowedError') {
        setError('Microphone permission was denied.')
      } else {
        setError('Microphone access is unavailable.')
      }
      stopTracks()
    }
  }

  function stopRecording() {
    const mediaRecorder = mediaRecorderRef.current
    if (mediaRecorder?.state === 'recording') {
      recordingStoppedAtRef.current = performance.now()
      stopTimer()
      mediaRecorder.stop()
    }
  }

  function cancelRecording() {
    recordingRequestRef.current += 1
    cancelledRef.current = true
    stopTimer()
    recordedDurationSecondsRef.current = 0
    recordingStartedAtRef.current = null
    recordingStoppedAtRef.current = null
    const mediaRecorder = mediaRecorderRef.current
    if (mediaRecorder?.state === 'recording') {
      mediaRecorder.stop()
    } else {
      stopTracks()
      setStatus('idle')
    }
    setRecordedFile(null)
    setSeconds(0)
    setPreviewUrl((current) => {
      if (current) {
        URL.revokeObjectURL(current)
      }
      return ''
    })
  }

  async function uploadRecording() {
    if (!recordedFile) {
      return
    }
    const success = await onRecorded(
      recordedFile,
      recordedDurationSecondsRef.current,
    )
    if (success) {
      setRecordedFile(null)
      setPreviewUrl((current) => {
        if (current) {
          URL.revokeObjectURL(current)
        }
        return ''
      })
      setStatus('idle')
      setSeconds(0)
      recordedDurationSecondsRef.current = 0
    }
  }

  // return (
  //   // <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      

  //   //   {error && (
  //   //     <p role="alert" className="mt-3 text-sm text-rose-700">
  //   //       {error}
  //   //     </p>
  //   //   )}

  //   //   {recordedFile && previewUrl && (
  //   //     <div className="mt-4">
  //   //       <audio controls src={previewUrl} className="w-full">
  //   //         Your browser does not support audio playback.
  //   //       </audio>
  //   //       <div className="mt-3 flex flex-wrap gap-2">
  //   //         <button
  //   //           type="button"
  //   //           onClick={uploadRecording}
  //   //           disabled={uploadBusy}
  //   //           className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
  //   //         >
  //   //           {uploadBusy ? 'Uploading...' : 'Upload Recording'}
  //   //         </button>
  //   //         <button
  //   //           type="button"
  //   //           onClick={cancelRecording}
  //   //           disabled={uploadBusy}
  //   //           className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
  //   //         >
  //   //           Cancel
  //   //         </button>
  //   //       </div>
  //   //     </div>
  //   //   )}
  //   // </div>
  // )
}

export function AssessmentAudioSection({
  candidateId,
  assessmentId,
  isActive = true,
}) {
  const navigate = useNavigate()
  const { logout } = useAuth()
  const fileInputRef = useRef(null)
  const fileValidationRequestRef = useRef(0)
  const {
    audioNotes,
    loading,
    error,
    unauthorized,
    uploading,
    uploadProgress,
    uploadError,
    uploadSuccess,
    markUnauthorized,
    refresh,
    upload,
  } = useAssessmentAudio(candidateId, assessmentId)
  const [validationError, setValidationError] = useState('')
  const [selectedFile, setSelectedFile] = useState(null)
  const [selectedFileDuration, setSelectedFileDuration] = useState(null)
  const [validatingFile, setValidatingFile] = useState(false)
  const [preparedQuestions, setPreparedQuestions] = useState([])
  const [preparedQuestionsLoading, setPreparedQuestionsLoading] = useState(true)
  const [preparedQuestionsError, setPreparedQuestionsError] = useState('')

  useEffect(() => () => {
    fileValidationRequestRef.current += 1
  }, [])

  useEffect(() => {
    if (!unauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [logout, navigate, unauthorized])

  useEffect(() => {
    const controller = new AbortController()
    setPreparedQuestions([])
    setPreparedQuestionsError('')
    setPreparedQuestionsLoading(true)

    async function loadPreparedQuestions() {
      try {
        const assessment = await fetchAssessment(
          candidateId,
          assessmentId,
          controller.signal,
        )
        if (!controller.signal.aborted) {
          setPreparedQuestions(
            Array.isArray(assessment.questions) ? assessment.questions : [],
          )
        }
      } catch (requestError) {
        if (controller.signal.aborted || requestError?.code === 'ERR_CANCELED') {
          return
        }
        if (requestError?.response?.status === 401) {
          markUnauthorized()
        }
        setPreparedQuestionsError(
          requestError?.response?.data?.message
            || 'Prepared assessment questions could not be loaded.',
        )
      } finally {
        if (!controller.signal.aborted) {
          setPreparedQuestionsLoading(false)
        }
      }
    }

    loadPreparedQuestions()
    return () => controller.abort()
  }, [assessmentId, candidateId, markUnauthorized])

  async function handleFileChange(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    const requestId = fileValidationRequestRef.current + 1
    fileValidationRequestRef.current = requestId
    const fileError = validateAudioFile(file)
    setSelectedFile(null)
    setSelectedFileDuration(null)
    setValidationError(fileError)
    if (fileError) {
      setValidatingFile(false)
      return
    }

    setValidatingFile(true)
    try {
      const durationSeconds = await getAudioFileDuration(file)
      if (requestId !== fileValidationRequestRef.current) return

      const durationError = validateAudioFile(file, durationSeconds)
      if (durationError) {
        setValidationError(durationError)
        return
      }

      setValidationError('')
      setSelectedFile(file)
      setSelectedFileDuration(durationSeconds)
    } catch {
      if (requestId === fileValidationRequestRef.current) {
        setValidationError(
          'Could not verify audio duration. Try a valid MP3, WAV, M4A or WebM file.',
        )
      }
    } finally {
      if (requestId === fileValidationRequestRef.current) {
        setValidatingFile(false)
      }
    }
  }

  async function handleUploadSelected() {
    if (!selectedFile) {
      return
    }

    setValidationError('')
    const success = await upload(selectedFile)
    if (success) {
      setSelectedFile(null)
      setSelectedFileDuration(null)
    }
  }

  async function handleRecordedUpload(file, durationSeconds) {
    const error = validateAudioFile(file, durationSeconds)
    if (error) {
      setValidationError(error)
      return false
    }

    setValidationError('')
    return upload(file)
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h3 className="text-base font-semibold text-slate-950">Audio Notes</h3>
          <p className="mt-1 text-sm text-slate-500">
            Upload or record an audio note up to 10 minutes long (125 MiB max)
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={loading || uploading}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Refresh
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.webm,audio/mpeg,audio/wav,audio/mp4,audio/webm"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || validatingFile}
            className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {uploading ? 'Uploading...' : 'Upload Audio'}
          </button>
        </div>
      </div>

      {selectedFile && (
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 sm:px-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {selectedFile.name}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {formatFileSize(selectedFile.size)}
                {selectedFileDuration !== null
                  ? ` · ${formatAudioDuration(selectedFileDuration)}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={handleUploadSelected}
              disabled={uploading || validatingFile}
              className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {uploading ? 'Uploading...' : 'Upload Selected'}
            </button>
          </div>
        </div>
      )}

      {(validationError || uploadError) && (
        <p role="alert" className="border-b border-rose-200 bg-rose-50 px-5 py-3 text-sm text-rose-700 sm:px-6">
          {validationError || uploadError}
        </p>
      )}
      {validatingFile && (
        <p role="status" className="border-b border-slate-200 px-5 py-3 text-sm text-slate-600 sm:px-6">
          Checking audio duration...
        </p>
      )}
      {uploadSuccess && (
        <p role="status" className="border-b border-emerald-200 bg-emerald-50 px-5 py-3 text-sm text-emerald-700 sm:px-6">
          {uploadSuccess}
        </p>
      )}
      {uploading && (
        <div className="border-b border-slate-200 px-5 py-3 sm:px-6">
          <p className="text-xs text-slate-500">Upload progress: {uploadProgress}%</p>
          <div className="mt-2 h-2 rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full bg-indigo-600 transition-all"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      <div className="px-5 py-5 sm:px-6">
        <BrowserRecorder
          onRecorded={handleRecordedUpload}
          uploadBusy={uploading}
          isActive={isActive}
        />
      </div>

      {loading ? (
        <div className="border-t border-slate-200 px-6 py-10 text-center text-sm text-slate-500">
          Loading audio notes...
        </div>
      ) : error ? (
        <div className="border-t border-slate-200 px-6 py-10 text-center">
          <p className="text-sm text-slate-600">{error}</p>
          <button
            type="button"
            onClick={refresh}
            className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : audioNotes.length === 0 ? (
        <div className="border-t border-slate-200 px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-900">No audio notes yet</p>
          <p className="mt-1 text-sm text-slate-500">
            Upload or record an audio note for this assessment.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border-t border-slate-200">
          {audioNotes.map((audioNote) => (
            <AudioHistoryItem
              key={audioNote.id}
              candidateId={candidateId}
              assessmentId={assessmentId}
              audioNote={audioNote}
              onUnauthorized={markUnauthorized}
              preparedQuestions={preparedQuestions}
              preparedQuestionsError={preparedQuestionsError}
              preparedQuestionsLoading={preparedQuestionsLoading}
            />
          ))}
        </div>
      )}
    </section>
  )
}
