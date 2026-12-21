import { apiClient } from './api'
import { CANDIDATE_STATUSES } from '../utils/candidates'

const PAGE_SIZE = 100

function getCandidateListData(response) {
  const data = response.data?.data
  if (!data
      || !Array.isArray(data.candidates)
      || !data.pagination
      || !Number.isFinite(data.pagination.page)
      || !Number.isFinite(data.pagination.limit)
      || !Number.isFinite(data.pagination.total)
      || !Number.isFinite(data.pagination.totalPages)) {
    throw new Error('Invalid candidate list response')
  }

  return data
}

export async function fetchCandidatePage(page = 1, options = {}) {
  const response = await apiClient.get('/candidates', {
    params: {
      page,
      limit: options.limit ?? PAGE_SIZE,
      includeArchived: options.includeArchived ?? 'false',
      ...(options.search ? { search: options.search } : {}),
      ...(options.status ? { status: options.status } : {}),
    },
  })

  return getCandidateListData(response)
}

export async function fetchCandidateList({
  page = 1,
  limit = 20,
  search,
  status,
  signal,
} = {}) {
  const response = await apiClient.get('/candidates', {
    params: {
      page,
      limit,
      includeArchived: 'false',
      ...(search ? { search } : {}),
      ...(status ? { status } : {}),
    },
    signal,
  })

  return getCandidateListData(response)
}

export async function fetchAllCandidates() {
  const firstPage = await fetchCandidatePage(1)
  const candidates = [...firstPage.candidates]
  const totalPages = firstPage.pagination.totalPages

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchCandidatePage(page)
    candidates.push(...nextPage.candidates)
  }

  return {
    candidates,
    pagination: {
      ...firstPage.pagination,
      total: firstPage.pagination.total,
      totalPages,
    },
  }
}

export async function fetchCandidateById(candidateId, signal) {
  const response = await apiClient.get(`/candidates/${candidateId}`, { signal })
  const candidate = response.data?.data?.candidate

  if (!candidate || typeof candidate.id !== 'string') {
    throw new Error('Invalid candidate response')
  }

  return candidate
}

export async function fetchCandidateActivity(candidateId, signal) {
  if (!candidateId) {
    throw new Error('Candidate ID is required.')
  }

  const response = await apiClient.get(
    `/candidates/${candidateId}/activity`,
    { signal },
  )
  const activities = response.data?.data?.activities

  if (!Array.isArray(activities)
      || activities.some((activity) => (
        typeof activity.id !== 'string'
        || typeof activity.eventType !== 'string'
        || typeof activity.description !== 'string'
        || typeof activity.actorType !== 'string'
        || typeof activity.actorName !== 'string'
        || !activity.createdAt
      ))) {
    throw new Error('Invalid candidate activity response')
  }

  return activities
}

export async function createCandidate(candidateData) {
  const response = await apiClient.post('/candidates', candidateData)
  const candidate = response.data?.data?.candidate

  if (!candidate || typeof candidate.id !== 'string') {
    throw new Error('Invalid candidate creation response')
  }

  return candidate
}

export async function updateCandidateStatus(candidateId, currentStatus) {
  if (!candidateId) {
    throw new Error('Candidate ID is required.')
  }
  if (!CANDIDATE_STATUSES.includes(currentStatus)) {
    throw new Error('Select a valid candidate status.')
  }

  const response = await apiClient.patch(
    `/candidates/${candidateId}/status`,
    { currentStatus },
  )
  const candidate = response.data?.data?.candidate

  if (
    !candidate
    || candidate.id !== candidateId
    || candidate.currentStatus !== currentStatus
  ) {
    throw new Error('Invalid candidate status update response.')
  }

  return candidate
}
