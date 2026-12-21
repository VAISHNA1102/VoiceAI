import { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import {
  fetchAssessmentAudioNotes,
  uploadAssessmentAudio,
} from '../services/assessment-audio'

function getErrorMessage(error) {
  return error?.response?.data?.errors?.[0]?.message
    || error?.response?.data?.message
    || error?.message
    || 'The audio request failed.'
}

export function useAssessmentAudio(candidateId, assessmentId) {
  const [audioNotes, setAudioNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploadError, setUploadError] = useState('')
  const [uploadSuccess, setUploadSuccess] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  const markUnauthorized = useCallback(() => {
    setUnauthorized(true)
  }, [])

  const loadAudioNotes = useCallback(async (signal) => {
    setLoading(true)
    setError('')
    setUnauthorized(false)

    try {
      const result = await fetchAssessmentAudioNotes({
        candidateId,
        assessmentId,
        signal,
      })
      setAudioNotes(result)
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
  }, [assessmentId, candidateId])

  useEffect(() => {
    const controller = new AbortController()
    loadAudioNotes(controller.signal)

    return () => controller.abort()
  }, [loadAudioNotes, refreshVersion])

  async function upload(file) {
    setUploading(true)
    setUploadProgress(0)
    setUploadError('')
    setUploadSuccess('')

    try {
      await uploadAssessmentAudio({
        candidateId,
        assessmentId,
        file,
        onUploadProgress: (event) => {
          if (event.total) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100))
          }
        },
      })
      setUploadSuccess('Audio uploaded successfully.')
      setRefreshVersion((version) => version + 1)
      return true
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        setUnauthorized(true)
      }
      setUploadError(getErrorMessage(requestError))
      return false
    } finally {
      setUploading(false)
    }
  }

  return {
    audioNotes,
    loading,
    error,
    unauthorized,
    uploading,
    uploadProgress,
    uploadError,
    uploadSuccess,
    markUnauthorized,
    refresh: () => setRefreshVersion((version) => version + 1),
    upload,
  }
}
