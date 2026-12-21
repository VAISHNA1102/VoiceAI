import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useAssessments } from '../../hooks/useAssessments'
import { AssessmentAudioSection } from './AssessmentAudioSection'
import {
  ASSESSMENT_STATUS_LABELS,
  ASSESSMENT_STATUS_STYLES,
  ASSESSMENT_STATUS_UPDATES,
} from '../../utils/assessments'
import { formatCandidateDate } from '../../utils/candidates'

function AssessmentStatusBadge({ status }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
        ASSESSMENT_STATUS_STYLES[status]
          || 'bg-slate-100 text-slate-700 ring-slate-200'
      }`}
    >
      {ASSESSMENT_STATUS_LABELS[status] || status}
    </span>
  )
}

function LoadingState() {
  return (
    <div className="px-6 py-12 text-center text-sm text-slate-500">
      Loading assessments...
    </div>
  )
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="px-6 py-12 text-center">
      <p className="text-sm text-slate-600">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        Retry
      </button>
    </div>
  )
}

export function AssessmentsSection({
  candidateId,
  showAudio = true,
  workspaceSelectedAssessmentId,
  onWorkspaceAssessmentSelected,
}) {
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [questionSetId, setQuestionSetId] = useState('')
  const {
    assessments,
    questionSets,
    selectedAssessment,
    selectedAssessmentId,
    loading,
    detailsLoading,
    error,
    unauthorized,
    mutationBusy,
    mutationError,
    mutationSuccess,
    refresh,
    openAssessment,
    create,
    updateStatus,
  } = useAssessments(candidateId)

  useEffect(() => {
    if (!unauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [logout, navigate, unauthorized])

  useEffect(() => {
    if (
      workspaceSelectedAssessmentId
      && workspaceSelectedAssessmentId !== selectedAssessmentId
    ) {
      openAssessment(workspaceSelectedAssessmentId)
    }
  }, [openAssessment, selectedAssessmentId, workspaceSelectedAssessmentId])

  useEffect(() => {
    if (questionSetId) {
      return
    }

    const availableSet = questionSets.find((questionSet) =>
      questionSet.questions.some((question) => question.selected)
    )
    if (availableSet) {
      setQuestionSetId(availableSet.id)
    }
  }, [questionSetId, questionSets])

  const availableQuestionSets = questionSets.filter((questionSet) =>
    questionSet.questions.some((question) => question.selected)
  )

  async function handleCreate(event) {
    event.preventDefault()
    if (!questionSetId) {
      return
    }

    const createdAssessmentId = await create(questionSetId)
    if (createdAssessmentId) {
      onWorkspaceAssessmentSelected?.(createdAssessmentId)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Assessments</h2>
          <p className="mt-1 text-sm text-slate-500">
            Create and track interview assessment history
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={loading || mutationBusy}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Refresh
        </button>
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

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : (
        <>
          <form
            onSubmit={handleCreate}
            className="border-b border-slate-200 bg-slate-50 px-5 py-5 sm:px-6"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="block flex-1 text-sm font-medium text-slate-700">
                Question set
                <select
                  value={questionSetId}
                  onChange={(event) => setQuestionSetId(event.target.value)}
                  disabled={mutationBusy || availableQuestionSets.length === 0}
                  className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 disabled:bg-slate-100"
                >
                  <option value="">Select a question set</option>
                  {availableQuestionSets.map((questionSet) => (
                    <option key={questionSet.id} value={questionSet.id}>
                      {questionSet.jobTitle}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={mutationBusy || !questionSetId}
                className="h-11 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {mutationBusy ? 'Creating...' : 'Create Assessment'}
              </button>
            </div>
            {questionSets.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No question sets exist for this candidate. Generate one in the
                Question Sets section first.
              </p>
            ) : availableQuestionSets.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                Existing question sets have no selected questions. Select questions
                before creating an assessment.
              </p>
            ) : null}
          </form>

          {assessments.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-slate-900">
                No assessments yet
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Create an assessment from a question set with selected questions.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {assessments.map((assessment) => (
                <article
                  key={assessment.id}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      Assessment · {formatCandidateDate(assessment.createdAt)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {assessment.questions.length} prepared question
                      {assessment.questions.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onWorkspaceAssessmentSelected?.(assessment.id)
                      openAssessment(assessment.id)
                    }}
                    className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open
                  </button>
                </article>
              ))}
            </div>
          )}

          {detailsLoading ? (
            <div className="border-t border-slate-200 px-6 py-10 text-center text-sm text-slate-500">
              Loading assessment...
            </div>
          ) : selectedAssessment ? (
            <div className="border-t border-slate-200 px-5 py-5 sm:px-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-950">
                    Assessment details
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Created {formatCandidateDate(selectedAssessment.createdAt)}
                  </p>
                </div>
                {/* <span className="text-xs text-slate-500">
                  Assessment ID: {selectedAssessment.id}
                </span> */}
              </div>

              {selectedAssessment.questions.length === 0 ? (
                <p className="mt-5 text-sm text-slate-500">
                  This assessment has no prepared questions.
                </p>
              ) : (
                <div className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {selectedAssessment.questions.map((question) => (
                    <article key={question.id} className="px-4 py-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold leading-6 text-slate-950">
                            {question.questionText}
                          </p>
                          {Array.isArray(question.keyPointsToListenFor)
                            && question.keyPointsToListenFor.length > 0 && (
                            <div className="mt-3 rounded-lg bg-indigo-50/70 px-3 py-2.5">
                              <p className="text-xs font-semibold text-indigo-900">
                                Key points to listen for
                              </p>
                              <ul className="mt-1 list-disc space-y-1 pl-5 text-xs leading-5 text-slate-700">
                                {question.keyPointsToListenFor.map((point, pointIndex) => (
                                  <li key={`${question.id}-key-point-${pointIndex}`}>
                                    {point}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {/* <p className="mt-2 text-xs text-slate-500">
                            Question ID: {question.id}
                          </p> */}
                        </div>
                        <select
                          value={question.status}
                          onChange={(event) =>
                            updateStatus(question.id, event.target.value)
                          }
                          disabled={mutationBusy}
                          aria-label={`Status for ${question.questionText}`}
                          className="h-10 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100 disabled:opacity-60"
                        >
                          <option value="NOT_ASKED" disabled>
                            Not asked
                          </option>
                          {ASSESSMENT_STATUS_UPDATES.map((status) => (
                            <option key={status} value={status}>
                              {ASSESSMENT_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="mt-3">
                        <AssessmentStatusBadge status={question.status} />
                      </div>
                    </article>
                  ))}
                </div>
              )}
              {selectedAssessmentId && selectedAssessment.id !== selectedAssessmentId && (
                <p className="mt-3 text-sm text-slate-500">
                  Loading the selected assessment...
                </p>
              )}
              {showAudio && (
                <AssessmentAudioSection
                  candidateId={candidateId}
                  assessmentId={selectedAssessment.id}
                />
              )}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}
