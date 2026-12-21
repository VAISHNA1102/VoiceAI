import { useCallback, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { fetchCandidateList } from '../services/candidates'

function getErrorMessage(error) {
  return error?.response?.data?.message
    || 'Unable to load candidates. Please try again.'
}

export function useCandidateList({
  page,
  limit = 20,
  search,
  status,
}) {
  const [candidates, setCandidates] = useState([])
  const [pagination, setPagination] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const requestRef = useRef(null)

  const loadCandidates = useCallback(async (signal) => {
    setLoading(true)
    setError('')
    setUnauthorized(false)

    try {
      const result = await fetchCandidateList({
        page,
        limit,
        search,
        status,
        signal,
      })
      setCandidates(result.candidates)
      setPagination(result.pagination)
    } catch (requestError) {
      if (axios.isCancel(requestError)) {
        return
      }

      if (requestError?.response?.status === 401) {
        setUnauthorized(true)
      }
      setError(getErrorMessage(requestError))
    } finally {
      if (!signal.aborted) {
        setLoading(false)
      }
    }
  }, [limit, page, search, status])

  useEffect(() => {
    const controller = new AbortController()
    requestRef.current = controller
    loadCandidates(controller.signal)

    return () => {
      controller.abort()
      if (requestRef.current === controller) {
        requestRef.current = null
      }
    }
  }, [loadCandidates, refreshVersion])

  return {
    candidates,
    pagination,
    loading,
    error,
    unauthorized,
    refresh: () => setRefreshVersion((version) => version + 1),
  }
}
