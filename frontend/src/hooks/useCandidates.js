import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchAllCandidates } from '../services/candidates'

function getErrorMessage(error) {
  return error?.response?.data?.message
    || 'Unable to load candidates. Please try again.'
}

export function useCandidates() {
  const [candidates, setCandidates] = useState([])
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const hasLoaded = useRef(false)

  const loadCandidates = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const result = await fetchAllCandidates()
      setCandidates(result.candidates)
      setPagination(result.pagination)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (hasLoaded.current) {
      return
    }

    hasLoaded.current = true
    loadCandidates()
  }, [loadCandidates])

  return {
    candidates,
    pagination,
    loading,
    error,
    refresh: loadCandidates,
  }
}
