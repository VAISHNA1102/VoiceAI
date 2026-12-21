import { apiClient } from './api'

function getAssessments(response) {
  const assessments = response.data?.data?.assessments
  if (!Array.isArray(assessments)) {
    throw new Error('Invalid assessment list response')
  }

  return assessments
}

function getAssessment(response) {
  const assessment = response.data?.data?.assessment
  if (!assessment || typeof assessment.id !== 'string') {
    throw new Error('Invalid assessment response')
  }

  return assessment
}

function getQuestion(response) {
  const question = response.data?.data?.question
  if (!question || typeof question.id !== 'string') {
    throw new Error('Invalid assessment question response')
  }

  return question
}

export async function fetchAssessments(candidateId, signal) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/assessments`,
    { signal },
  )

  return getAssessments(response)
}

export async function fetchAssessment(candidateId, assessmentId, signal) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/assessments/${assessmentId}`,
    { signal },
  )

  return getAssessment(response)
}

export async function createAssessment(candidateId, questionSetId) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/assessments`,
    { questionSetId },
  )

  return getAssessment(response)
}

export async function updateAssessmentQuestionStatus({
  candidateId,
  assessmentId,
  assessmentQuestionId,
  status,
}) {
  const response = await apiClient.patch(
    `/candidates/${candidateId}/assessments/${assessmentId}/questions/${assessmentQuestionId}/status`,
    { status },
  )

  return getQuestion(response)
}
