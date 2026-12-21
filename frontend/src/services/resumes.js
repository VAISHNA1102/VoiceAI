import { apiClient } from './api'

let pendingDriveResumeDraft = null

export function setPendingDriveResumeDraft(draft) {
  pendingDriveResumeDraft = draft
}

export function getPendingDriveResumeDraft() {
  return pendingDriveResumeDraft
}

export function clearPendingDriveResumeDraft() {
  pendingDriveResumeDraft = null
}

function getResumeList(response) {
  const resumes = response.data?.data?.resumes
  if (!Array.isArray(resumes)) {
    throw new Error('Invalid resume list response')
  }

  return resumes
}

function getResumeProfile(response) {
  const profile = response.data?.data?.profile
  if (!profile || typeof profile.id !== 'string') {
    throw new Error('Invalid resume profile response')
  }

  return profile
}

export async function fetchCandidateResumes(candidateId, signal) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/resumes`,
    { signal },
  )

  return getResumeList(response)
}

export async function fetchResumeProfile(candidateId, resumeId, signal) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/resumes/${resumeId}/profile`,
    { signal },
  )

  return getResumeProfile(response)
}

export async function parseResumeProfile({
  candidateId,
  resumeId,
  reprocess = false,
}) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/resumes/${resumeId}/profile/parse`,
    reprocess ? { reprocess: true } : {},
  )

  return getResumeProfile(response)
}

export async function saveResumeProfileReview({
  candidateId,
  resumeId,
  profile,
}) {
  const response = await apiClient.put(
    `/candidates/${candidateId}/resumes/${resumeId}/profile/review`,
    profile,
  )

  return getResumeProfile(response)
}

export async function confirmResumeProfile({ candidateId, resumeId }) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/resumes/${resumeId}/profile/confirm`,
  )

  return getResumeProfile(response)
}

export async function uploadResume(candidateId, file) {
  const formData = new FormData()
  formData.append('resume', file)

  const response = await apiClient.post(
    `/candidates/${candidateId}/resumes`,
    formData,
    {
      headers: {
        'Content-Type': undefined,
      },
    },
  )
  const resume = response.data?.data?.resume

  if (!resume || typeof resume.id !== 'string') {
    throw new Error('Invalid resume upload response')
  }

  return resume
}

export async function importResumeFromDrive({ candidateId, driveUrl }) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/resumes/import-drive`,
    { driveUrl },
  )
  const resume = response.data?.data?.resume

  if (!resume || typeof resume.id !== 'string') {
    throw new Error('Invalid Drive resume import response')
  }

  return resume
}

export async function previewResumeFromDrive(driveUrl) {
  const response = await apiClient.post('/resumes/drive-preview', { driveUrl })
  const candidateDetails = response.data?.data?.candidateDetails

  if (
    !candidateDetails
    || !['fullName', 'email', 'phone'].every(
      (field) => typeof candidateDetails[field] === 'string',
    )
  ) {
    throw new Error('Invalid Drive resume preview response')
  }

  return candidateDetails
}

function getDownloadFilename(disposition, fallbackFilename) {
  if (!disposition) {
    return fallbackFilename
  }

  const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i)
  if (utfMatch) {
    try {
      return decodeURIComponent(utfMatch[1])
    } catch {
      return fallbackFilename
    }
  }

  const match = disposition.match(/filename="?([^";]+)"?/i)
  return match ? match[1] : fallbackFilename
}

export async function downloadResume({
  candidateId,
  resumeId,
  fallbackFilename,
}) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/resumes/${resumeId}/download`,
    { responseType: 'blob' },
  )
  const filename = getDownloadFilename(
    response.headers['content-disposition'],
    fallbackFilename,
  )
  const objectUrl = URL.createObjectURL(response.data)
  const anchor = document.createElement('a')

  anchor.href = objectUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
}
