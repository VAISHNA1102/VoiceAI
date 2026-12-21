import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import {
  confirmResumeProfile,
  fetchResumeProfile,
  parseResumeProfile,
  saveResumeProfileReview,
} from '../services/resumes'

function getErrorMessage(error) {
  return error?.response?.data?.errors?.[0]?.message
    || error?.response?.data?.message
    || 'Unable to load resume profile information.'
}

export function useResumeProfile(candidateId, resumeId) {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(Boolean(resumeId))
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState(!resumeId)
  const [unauthorized, setUnauthorized] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const [mutationBusy, setMutationBusy] = useState(false)
  const [mutationError, setMutationError] = useState('')
  const [mutationSuccess, setMutationSuccess] = useState('')

  const loadProfile = useCallback(async (signal) => {
    if (!resumeId) {
      setProfile(null)
      setLoading(false)
      setUnavailable(true)
      setError('')
      setUnauthorized(false)
      return
    }

    setProfile(null)
    setLoading(true)
    setError('')
    setUnavailable(false)
    setUnauthorized(false)

    try {
      const result = await fetchResumeProfile(candidateId, resumeId, signal)
      setProfile(result)
    } catch (requestError) {
      if (axios.isCancel(requestError)) {
        return
      }

      const status = requestError?.response?.status
      setUnavailable(status === 404)
      setUnauthorized(status === 401)
      setError(status === 404 ? '' : getErrorMessage(requestError))
    } finally {
      if (!signal.aborted) {
        setLoading(false)
      }
    }
  }, [candidateId, resumeId])

  useEffect(() => {
    const controller = new AbortController()
    loadProfile(controller.signal)

    return () => controller.abort()
  }, [loadProfile, refreshVersion])

  async function runMutation(operation, successMessage) {
    setMutationBusy(true)
    setMutationError('')
    setMutationSuccess('')

    try {
      const result = await operation()
      setProfile(result)
      setUnavailable(false)
      setMutationSuccess(successMessage)
      setRefreshVersion((version) => version + 1)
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
  }

  return {
    profile,
    loading,
    error,
    unavailable,
    unauthorized,
    mutationBusy,
    mutationError,
    mutationSuccess,
    refresh: () => setRefreshVersion((version) => version + 1),
    parse: (reprocess = false) => runMutation(
      () => parseResumeProfile({
        candidateId,
        resumeId,
        reprocess,
      }),
      reprocess ? 'Resume parsing retried.' : 'Resume parsing completed.',
    ),
    saveReview: (reviewedProfile) => runMutation(
      () => saveResumeProfileReview({
        candidateId,
        resumeId,
        profile: reviewedProfile,
      }),
      'HR-reviewed profile saved.',
    ),
    confirm: () => runMutation(
      () => confirmResumeProfile({ candidateId, resumeId }),
      'Resume profile confirmed.',
    ),
  }
}
