import { useEffect } from 'react'
import {
  Link,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useAssessments } from '../hooks/useAssessments'
import { formatCandidateDate } from '../utils/candidates'

export function CandidateWorkspaceAudioPage() {
  const { candidateId } = useParams()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const {
    selectedAssessmentId: workspaceSelectedAssessmentId,
    setSelectedAssessmentId,
  } = useOutletContext()
  const {
    assessments,
    selectedAssessment,
    selectedAssessmentId,
    loading,
    detailsLoading,
    error,
    unauthorized,
    mutationError,
    refresh,
    openAssessment,
  } = useAssessments(candidateId)

  useEffect(() => {
    if (!unauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [logout, navigate, unauthorized])

  useEffect(() => {
    if (loading || error || !workspaceSelectedAssessmentId) {
      return
    }

    const assessmentExists = assessments.some(
      (assessment) => assessment.id === workspaceSelectedAssessmentId,
    )
    if (!assessmentExists) {
      setSelectedAssessmentId('')
      return
    }

    if (selectedAssessmentId !== workspaceSelectedAssessmentId) {
      openAssessment(workspaceSelectedAssessmentId)
    }
  }, [
    assessments,
    error,
    loading,
    openAssessment,
    selectedAssessmentId,
    setSelectedAssessmentId,
    workspaceSelectedAssessmentId,
  ])

  function handleAssessmentChange(event) {
    const assessmentId = event.target.value
    setSelectedAssessmentId(assessmentId)
    if (assessmentId) {
      openAssessment(assessmentId)
    }
  }

  const selectedAssessmentIsCurrent = selectedAssessment?.id
    === workspaceSelectedAssessmentId

  return (
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
        <h2 className="text-lg font-semibold text-slate-950">Audio &amp; Transcript</h2>
        <p className="mt-1 text-sm text-slate-500">
          Select an assessment to view its recordings, transcripts, and interview review.
        </p>
      </div>

      {loading ? (
        <div className="px-6 py-10 text-center text-sm text-slate-500">
          Loading assessments...
        </div>
      ) : error ? (
        <div className="px-6 py-10 text-center">
          <p role="alert" className="text-sm text-rose-700">{error}</p>
          <button
            type="button"
            onClick={refresh}
            className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : assessments.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-900">No assessments available</p>
          <p className="mt-1 text-sm text-slate-500">
            Create an assessment before adding or reviewing audio.
          </p>
          <Link
            to={`/candidates/${candidateId}/workspace/assessment`}
            className="mt-4 inline-flex rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Go to Assessment
          </Link>
        </div>
      ) : (
        <div className="px-5 py-5 sm:px-6">
          <label className="block max-w-xl text-sm font-medium text-slate-700">
            Assessment
            <select
              value={workspaceSelectedAssessmentId || ''}
              onChange={handleAssessmentChange}
              className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
            >
              <option value="">Select an assessment</option>
              {assessments.map((assessment) => (
                <option key={assessment.id} value={assessment.id}>
                  Assessment · {formatCandidateDate(assessment.createdAt)}
                </option>
              ))}
            </select>
          </label>

          {!workspaceSelectedAssessmentId ? (
            <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
              Choose an assessment to display the audio and transcript records associated with it.
            </p>
          ) : detailsLoading ? (
            <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">
              Loading the selected assessment...
            </p>
          ) : selectedAssessmentIsCurrent ? null : (
            <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-5">
              <p role="alert" className="text-sm text-rose-700">
                {mutationError || 'The selected assessment could not be loaded.'}
              </p>
              <button
                type="button"
                onClick={() => openAssessment(workspaceSelectedAssessmentId)}
                className="mt-3 rounded-xl border border-rose-300 bg-white px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
