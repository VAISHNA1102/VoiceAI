import { apiClient } from './api'

function getQuestionSets(response) {
  const questionSets = response.data?.data?.questionSets
  if (!Array.isArray(questionSets)) {
    throw new Error('Invalid question set list response')
  }

  return questionSets
}

function getQuestionSet(response) {
  const questionSet = response.data?.data?.questionSet
  if (!questionSet || typeof questionSet.id !== 'string') {
    throw new Error('Invalid question set response')
  }

  return questionSet
}

function getQuestion(response) {
  const question = response.data?.data?.question
  if (!question || typeof question.id !== 'string') {
    throw new Error('Invalid question response')
  }

  return question
}

export async function fetchQuestionSets(candidateId, signal) {
  const response = await apiClient.get(
    `/candidates/${candidateId}/question-sets`,
    { signal },
  )

  return getQuestionSets(response)
}

export async function generateQuestionSet({
  candidateId,
  resumeId,
  roleContext,
}) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`,
    roleContext,
  )

  return getQuestionSet(response)
}

export async function addQuestion({
  candidateId,
  questionSetId,
  question,
}) {
  const response = await apiClient.post(
    `/candidates/${candidateId}/question-sets/${questionSetId}/questions`,
    question,
  )

  return getQuestion(response)
}

export async function editQuestion({
  candidateId,
  questionSetId,
  questionId,
  updates,
}) {
  const response = await apiClient.patch(
    `/candidates/${candidateId}/question-sets/${questionSetId}/questions/${questionId}`,
    updates,
  )

  return getQuestion(response)
}

export async function deleteQuestion({
  candidateId,
  questionSetId,
  questionId,
}) {
  const response = await apiClient.delete(
    `/candidates/${candidateId}/question-sets/${questionSetId}/questions/${questionId}`,
  )

  return response.data?.data?.question
}

export async function setQuestionSelected({
  candidateId,
  questionSetId,
  questionId,
  selected,
}) {
  const response = await apiClient.patch(
    `/candidates/${candidateId}/question-sets/${questionSetId}/questions/${questionId}/selection`,
    { selected },
  )

  return getQuestion(response)
}

export async function reorderQuestions({
  candidateId,
  questionSetId,
  questionIds,
}) {
  const response = await apiClient.patch(
    `/candidates/${candidateId}/question-sets/${questionSetId}/reorder`,
    { questionIds },
  )

  return getQuestionSet(response)
}
