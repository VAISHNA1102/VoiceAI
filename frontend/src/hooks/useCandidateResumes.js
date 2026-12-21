import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { fetchCandidateResumes } from '../services/resumes'

function getErrorMessage(error) {
  return error?.response?.data?.message
    || 'Unable to load resume information.'
}

export function useCandidateResumes(candidateId) {
  const [resumes, setResumes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)

  const loadResumes = useCallback(async (signal) => {
    setResumes([])
    setLoading(true)
    setError('')
    setUnauthorized(false)

    try {
      const result = await fetchCandidateResumes(candidateId, signal)
      setResumes(result)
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
    loadResumes(controller.signal)

    return () => controller.abort()
  }, [loadResumes, refreshVersion])

  return {
    resumes,
    loading,
    error,
    unauthorized,
    refresh: () => setRefreshVersion((version) => version + 1),
  }
}
