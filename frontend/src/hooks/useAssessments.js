import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import {
  createAssessment,
  fetchAssessment,
  fetchAssessments,
  updateAssessmentQuestionStatus,
} from '../services/assessments'
import { fetchQuestionSets } from '../services/question-sets'

function getErrorMessage(error) {
  return error?.response?.data?.errors?.[0]?.message
    || error?.response?.data?.message
    || error?.message
    || 'The assessment request failed.'
}

export function useAssessments(candidateId) {
  const [assessments, setAssessments] = useState([])
  const [questionSets, setQuestionSets] = useState([])
  const [selectedAssessment, setSelectedAssessment] = useState(null)
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [mutationBusy, setMutationBusy] = useState(false)
  const [mutationError, setMutationError] = useState('')
  const [mutationSuccess, setMutationSuccess] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  const loadAssessments = useCallback(async (signal) => {
    setLoading(true)
    setError('')
    setUnauthorized(false)

    try {
      const [assessmentResult, questionSetResult] = await Promise.all([
        fetchAssessments(candidateId, signal),
        fetchQuestionSets(candidateId, signal),
      ])
      setAssessments(assessmentResult)
      setQuestionSets(questionSetResult)
    } catch (requestError) {
      if (axios.isCancel(requestError)) {
        return
      }

      setUnauthorized(requestError?.response?.status === 401)
      setError(getErrorMessage(requestError))
    } finally {
      if (!signal.aborted) {
        setLoading(false)
      }
    }
  }, [candidateId])

  useEffect(() => {
    const controller = new AbortController()
    loadAssessments(controller.signal)

    return () => controller.abort()
  }, [loadAssessments, refreshVersion])

  async function runMutation(operation, successMessage) {
    setMutationBusy(true)
    setMutationError('')
    setMutationSuccess('')

    try {
      const result = await operation()
      setMutationSuccess(successMessage)
      return result
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        setUnauthorized(true)
      }
      setMutationError(getErrorMessage(requestError))
      return null
    } finally {
      setMutationBusy(false)
    }
  }

  async function openAssessment(assessmentId) {
    setSelectedAssessmentId(assessmentId)
    setDetailsLoading(true)

    try {
      const result = await fetchAssessment(candidateId, assessmentId)
      setSelectedAssessment(result)
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        setUnauthorized(true)
      }
      setMutationError(getErrorMessage(requestError))
    } finally {
      setDetailsLoading(false)
    }
  }

  async function create(questionSetId) {
    const result = await runMutation(
      () => createAssessment(candidateId, questionSetId),
      'Assessment created.',
    )
    if (!result) {
      return null
    }

    setSelectedAssessment(result)
    setSelectedAssessmentId(result.id)
    setRefreshVersion((version) => version + 1)
    return result.id
  }

  async function updateStatus(assessmentQuestionId, status) {
    const result = await runMutation(
      () => updateAssessmentQuestionStatus({
        candidateId,
        assessmentId: selectedAssessmentId,
        assessmentQuestionId,
        status,
      }),
      'Question status updated.',
    )
    if (!result) {
      return false
    }

    try {
      const refreshed = await fetchAssessment(
        candidateId,
        selectedAssessmentId,
      )
      setSelectedAssessment(refreshed)
      setRefreshVersion((version) => version + 1)
    } catch (requestError) {
      setMutationError(getErrorMessage(requestError))
    }
    return true
  }

  return {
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
    refresh: () => setRefreshVersion((version) => version + 1),
    openAssessment,
    create,
    updateStatus,
  }
}
