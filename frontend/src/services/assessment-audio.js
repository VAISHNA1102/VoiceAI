import { apiClient } from './api'

function getAudioNotes(response) {
  const audioNotes = response.data?.data?.audioNotes
  if (!Array.isArray(audioNotes)) {
    throw new Error('Invalid audio list response')
  }

  return audioNotes
}

function getAudioNote(response) {
  const audioNote = response.data?.data?.audioNote
  if (!audioNote || typeof audioNote.id !== 'string') {
    throw new Error('Invalid audio upload response')
  }

  return audioNote
}

function getAudioTranscription(response) {
  const transcription = response.data?.data?.transcription
  const validStatuses = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']
  if (
    !transcription
    || typeof transcription.audioId !== 'string'
    || !validStatuses.includes(transcription.status)
    || !(transcription.transcript === null || typeof transcription.transcript === 'string')
    || !(transcription.errorCode === null || typeof transcription.errorCode === 'string')
  ) {
    throw new Error('Invalid audio transcription response')
  }

  return transcription
}

function getInterviewExtraction(response) {
  const extraction = response.data?.data?.extraction
  const validStatuses = ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED']
  if (
    !extraction
    || typeof extraction.id !== 'string'
    || typeof extraction.audioId !== 'string'
    || !validStatuses.includes(extraction.status)
    || !(extraction.proposed === null || typeof extraction.proposed === 'object')
    || !(extraction.reviewed === null || typeof extraction.reviewed === 'object')
  ) {
    throw new Error('Invalid interview extraction response')
  }

  return extraction
}

function getInterviewExtractionUrl({ candidateId, assessmentId, audioId }) {
  return `/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/extraction`
}

export async function fetchAssessmentAudioNotes({
  candidateId,
  assessmentId,
  signal,
}) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/assessments/${assessmentId}/audio`,
    { signal },
  )

  return getAudioNotes(response)
}

export async function uploadAssessmentAudio({
  candidateId,
  assessmentId,
  file,
  onUploadProgress,
}) {
  const formData = new FormData()
  formData.append('audio', file)

  const response = await apiClient.post(
    `/candidates/${candidateId}/assessments/${assessmentId}/audio`,
    formData,
    {
      headers: {
        'Content-Type': undefined,
      },
      onUploadProgress,
    },
  )

  return getAudioNote(response)
}

export async function transcribeAssessmentAudio({
  candidateId,
  assessmentId,
  audioId,
}) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/transcribe`,
  )

  return getAudioTranscription(response)
}

export async function fetchAssessmentAudioTranscription({
  candidateId,
  assessmentId,
  audioId,
  signal,
}) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/transcription`,
    { signal },
  )

  return getAudioTranscription(response)
}

export async function startAssessmentAudioExtraction({
  candidateId,
  assessmentId,
  audioId,
}) {
  const response = await apiClient.post(
    getInterviewExtractionUrl({ candidateId, assessmentId, audioId }),
  )

  return getInterviewExtraction(response)
}

export async function fetchAssessmentAudioExtraction({
  candidateId,
  assessmentId,
  audioId,
  signal,
}) {
  const response = await apiClient.get(
    getInterviewExtractionUrl({ candidateId, assessmentId, audioId }),
    { signal },
  )

  return getInterviewExtraction(response)
}

export async function saveAssessmentAudioExtractionReview({
  candidateId,
  assessmentId,
  audioId,
  updates,
}) {
  const response = await apiClient.patch(
    getInterviewExtractionUrl({ candidateId, assessmentId, audioId }),
    updates,
  )

  return getInterviewExtraction(response)
}

export async function confirmAssessmentAudioExtraction({
  candidateId,
  assessmentId,
  audioId,
}) {
  const response = await apiClient.post(
    `${getInterviewExtractionUrl({ candidateId, assessmentId, audioId })}/confirm`,
  )

  return getInterviewExtraction(response)
}

export async function downloadAssessmentAudio({
  candidateId,
  assessmentId,
  audioId,
}) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/download`,
    { responseType: 'blob' },
  )
  const disposition = response.headers['content-disposition']
  const match = disposition && disposition.match(/filename="?([^";]+)"?/i)

  return {
    blob: response.data,
    filename: match ? match[1] : 'assessment-audio',
  }
}
