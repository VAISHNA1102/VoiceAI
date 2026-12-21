import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import {
  addQuestion,
  deleteQuestion,
  editQuestion,
  fetchQuestionSets,
  generateQuestionSet,
  reorderQuestions,
  setQuestionSelected,
} from '../services/question-sets'

function getErrorMessage(error) {
  return error?.response?.data?.errors?.[0]?.message
    || error?.response?.data?.message
    || error?.message
    || 'The question set request failed.'
}

export function useQuestionSets(candidateId) {
  const [questionSets, setQuestionSets] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [mutationBusy, setMutationBusy] = useState(false)
  const [mutationError, setMutationError] = useState('')
  const [mutationSuccess, setMutationSuccess] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  const loadQuestionSets = useCallback(async (signal) => {
    setLoading(true)
    setError('')
    setUnauthorized(false)

    try {
      const result = await fetchQuestionSets(candidateId, signal)
      setQuestionSets(result)
    } catch (requestError) {
      if (axios.isCancel(requestError)) {
        return
      }

      setUnauthorized(requestError?.response?.status === 401)
      setError(getErrorMessage(requestError))
    } finally {
      if (!signal || !signal.aborted) {
        setLoading(false)
      }
    }
  }, [candidateId])

  useEffect(() => {
    const controller = new AbortController()
    loadQuestionSets(controller.signal)

    return () => controller.abort()
  }, [loadQuestionSets, refreshVersion])

  const runMutation = useCallback(async (operation, successMessage) => {
    setMutationBusy(true)
    setMutationError('')
    setMutationSuccess('')

    try {
      await operation()
      await loadQuestionSets()
      setMutationSuccess(successMessage)
      return true
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        setUnauthorized(true)
      }
      setMutationError(getErrorMessage(requestError))
      return false
    } finally {
      setMutationBusy(false)
    }
  }, [loadQuestionSets])

  return {
    questionSets,
    loading,
    error,
    unauthorized,
    mutationBusy,
    mutationError,
    mutationSuccess,
    refresh: () => setRefreshVersion((version) => version + 1),
    generate: ({ resumeId, roleContext }) => runMutation(
      () => generateQuestionSet({
        candidateId,
        resumeId,
        roleContext,
      }),
      'Question set generated.',
    ),
    add: (questionSetId, question) => runMutation(
      () => addQuestion({
        candidateId,
        questionSetId,
        question,
      }),
      'Question added.',
    ),
    edit: (questionSetId, questionId, updates) => runMutation(
      () => editQuestion({
        candidateId,
        questionSetId,
        questionId,
        updates,
      }),
      'Question updated.',
    ),
    remove: (questionSetId, questionId) => runMutation(
      () => deleteQuestion({
        candidateId,
        questionSetId,
        questionId,
      }),
      'Question deleted.',
    ),
    setSelected: (questionSetId, questionId, selected) => runMutation(
      () => setQuestionSelected({
        candidateId,
        questionSetId,
        questionId,
        selected,
      }),
      selected ? 'Question selected.' : 'Question deselected.',
    ),
    reorder: (questionSetId, questionIds) => runMutation(
      () => reorderQuestions({
        candidateId,
        questionSetId,
        questionIds,
      }),
      'Question order updated.',
    ),
  }
}
