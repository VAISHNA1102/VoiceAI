import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useQuestionSets } from '../../hooks/useQuestionSets'
import {
  QUESTION_CATEGORIES,
  QUESTION_CATEGORY_LABELS,
  QUESTION_SOURCE_LABELS,
} from '../../utils/question-sets'
import { formatCandidateDate } from '../../utils/candidates'

function getValidationMessage(values) {
  if (!values.resumeId) {
    return 'Select a resume.'
  }
  if (!values.jobTitle.trim()) {
    return 'Job title is required.'
  }
  if (values.jobTitle.trim().length > 200) {
    return 'Job title must be 200 characters or fewer.'
  }
  if (values.department.trim().length > 200) {
    return 'Department must be 200 characters or fewer.'
  }
  if (values.jobDescription.trim().length > 15000) {
    return 'Job description must be 15,000 characters or fewer.'
  }
  if (values.roleRequirements.trim().length > 10000) {
    return 'Role requirements must be 10,000 characters or fewer.'
  }
  return ''
}

function getQuestionValidation(values, includeCategory = true) {
  if (!values.questionText.trim()) {
    return 'Question text is required.'
  }
  if (values.questionText.trim().length > 2000) {
    return 'Question text must be 2,000 characters or fewer.'
  }
  if (includeCategory && !values.category) {
    return 'Select a category.'
  }
  if (!values.rationale.trim()) {
    return 'Rationale is required.'
  }
  if (values.rationale.trim().length > 1500) {
    return 'Rationale must be 1,500 characters or fewer.'
  }
  if (values.sourceEvidence.trim().length > 1000) {
    return 'Source evidence must be 1,000 characters or fewer.'
  }
  return ''
}

function GenerateQuestionSetForm({
  resumes,
  mutationBusy,
  onGenerate,
}) {
  const [values, setValues] = useState({
    resumeId: '',
    jobTitle: '',
    department: '',
    jobDescription: '',
    roleRequirements: '',
  })
  const [validationError, setValidationError] = useState('')

  useEffect(() => {
    if (!values.resumeId && resumes.length > 0) {
      setValues((current) => ({ ...current, resumeId: resumes[0].id }))
    }
  }, [resumes, values.resumeId])

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setValidationError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const error = getValidationMessage(values)
    if (error) {
      setValidationError(error)
      return
    }

    const success = await onGenerate({
      resumeId: values.resumeId,
      roleContext: {
        jobTitle: values.jobTitle.trim(),
        ...(values.department.trim()
          ? { department: values.department.trim() }
          : {}),
        ...(values.jobDescription.trim()
          ? { jobDescription: values.jobDescription.trim() }
          : {}),
        ...(values.roleRequirements.trim()
          ? { roleRequirements: values.roleRequirements.trim() }
          : {}),
      },
    })

    if (success) {
      setValues({
        resumeId: resumes[0]?.id || '',
        jobTitle: '',
        department: '',
        jobDescription: '',
        roleRequirements: '',
      })
    }
  }

  if (resumes.length === 0) {
    return (
      <div className="rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-600">
        Upload a resume before generating a question set.
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {validationError && (
        <p role="alert" className="text-sm text-rose-700">
          {validationError}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">
          Resume
          <select
            value={values.resumeId}
            onChange={(event) => updateField('resumeId', event.target.value)}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          >
            {resumes.map((resume) => (
              <option key={resume.id} value={resume.id}>
                {resume.originalFilename} · Version {resume.version}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Job title
          <input
            value={values.jobTitle}
            onChange={(event) => updateField('jobTitle', event.target.value)}
            maxLength={200}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
            placeholder="e.g. Senior Backend Engineer"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Department
          <input
            value={values.department}
            onChange={(event) => updateField('department', event.target.value)}
            maxLength={200}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Job description
          <textarea
            value={values.jobDescription}
            onChange={(event) => updateField('jobDescription', event.target.value)}
            maxLength={15000}
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
          Role requirements
          <textarea
            value={values.roleRequirements}
            onChange={(event) => updateField('roleRequirements', event.target.value)}
            maxLength={10000}
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        The selected resume must have a confirmed profile.
      </p>
      <button
        type="submit"
        disabled={mutationBusy}
        className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {mutationBusy ? 'Generating...' : 'Generate question set'}
      </button>
    </form>
  )
}

function QuestionForm({
  initialValues,
  includeCategory,
  includeSourceEvidence,
  submitLabel,
  mutationBusy,
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState(initialValues)
  const [validationError, setValidationError] = useState('')

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setValidationError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const error = getQuestionValidation(values, includeCategory)
    if (error) {
      setValidationError(error)
      return
    }

    const success = await onSubmit({
      questionText: values.questionText.trim(),
      category: values.category,
      rationale: values.rationale.trim(),
      ...(values.sourceEvidence.trim()
        ? { sourceEvidence: values.sourceEvidence.trim() }
        : {}),
    })

    if (success) {
      onCancel()
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {validationError && (
        <p role="alert" className="text-sm text-rose-700">
          {validationError}
        </p>
      )}
      <label className="block text-sm font-medium text-slate-700">
        Question
        <textarea
          value={values.questionText}
          onChange={(event) => updateField('questionText', event.target.value)}
          maxLength={2000}
          rows={3}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
        />
      </label>
      {includeCategory && (
        <label className="block text-sm font-medium text-slate-700">
          Category
          <select
            value={values.category}
            onChange={(event) => updateField('category', event.target.value)}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="">Select category</option>
            {QUESTION_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {QUESTION_CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm font-medium text-slate-700">
        Rationale
        <textarea
          value={values.rationale}
          onChange={(event) => updateField('rationale', event.target.value)}
          maxLength={1500}
          rows={3}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
        />
      </label>
      {includeSourceEvidence && (
        <label className="block text-sm font-medium text-slate-700">
          Source evidence
          <input
            value={values.sourceEvidence}
            onChange={(event) => updateField('sourceEvidence', event.target.value)}
            maxLength={1000}
            className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          />
        </label>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={mutationBusy}
          className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
        >
          {submitLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

function QuestionSetCard({
  questionSet,
  mutationBusy,
  onAdd,
  onEdit,
  onDelete,
  onSelect,
  onReorder,
  onPrint,
}) {
  const [addOpen, setAddOpen] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const questions = [...questionSet.questions].sort(
    (left, right) => left.displayOrder - right.displayOrder,
  )

  function moveQuestion(index, direction) {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= questions.length) {
      return
    }

    const reordered = [...questions]
    const [moved] = reordered.splice(index, 1)
    reordered.splice(targetIndex, 0, moved)
    onReorder(questionSet.id, reordered.map((question) => question.id))
  }

  return (
    <article className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-950">
              {questionSet.jobTitle}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {[questionSet.department, questionSet.jobDescription]
                .filter(Boolean)
                .join(' · ') || 'Role context'}
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Created {formatCandidateDate(questionSet.createdAt)}
              {questionSet.provider ? ` · ${questionSet.provider}` : ''}
              {questionSet.model ? ` · ${questionSet.model}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {questions.length > 0 && (
              <button
                type="button"
                onClick={() => onPrint(questionSet.id)}
                disabled={mutationBusy}
                className="rounded-xl border border-indigo-300 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Download PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddOpen((open) => !open)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Add question
            </button>
          </div>
        </div>
        {questionSet.roleRequirements && (
          <p className="mt-3 text-sm leading-6 text-slate-600">
            <span className="font-medium text-slate-800">Role requirements:</span>{' '}
            {questionSet.roleRequirements}
          </p>
        )}
      </div>

      {addOpen && (
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-5 sm:px-6">
          <QuestionForm
            initialValues={{
              questionText: '',
              category: '',
              rationale: '',
              sourceEvidence: '',
            }}
            includeCategory
            includeSourceEvidence
            submitLabel="Add question"
            mutationBusy={mutationBusy}
            onSubmit={(question) => onAdd(questionSet.id, question)}
            onCancel={() => setAddOpen(false)}
          />
        </div>
      )}

      {questions.length === 0 ? (
        <div className="px-6 py-10 text-center text-sm text-slate-500">
          No questions in this set.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {questions.map((question, index) => (
            <article key={question.id} className="px-5 py-5 sm:px-6">
              {editingId === question.id ? (
                <QuestionForm
                  initialValues={{
                    questionText: question.questionText,
                    category: question.category,
                    rationale: question.rationale,
                    sourceEvidence: '',
                  }}
                  includeCategory
                  includeSourceEvidence={false}
                  submitLabel="Save changes"
                  mutationBusy={mutationBusy}
                  onSubmit={(updates) => onEdit(
                    questionSet.id,
                    question.id,
                    {
                      questionText: updates.questionText,
                      category: updates.category,
                      rationale: updates.rationale,
                    },
                  )}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-sm font-semibold leading-6 text-slate-950">
                        {question.questionText}
                      </p>
                      {question.generatedQuestionText
                        && question.generatedQuestionText !== question.questionText && (
                        <p className="mt-2 text-xs text-slate-500">
                          Original: {question.generatedQuestionText}
                        </p>
                      )}
                      <p className="mt-3 text-sm leading-6 text-slate-600">
                        {question.rationale}
                      </p>
                      {Array.isArray(question.keyPointsToListenFor)
                        && question.keyPointsToListenFor.length > 0 && (
                        <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3 py-3">
                          <p className="text-xs font-semibold text-indigo-900">
                            Key points to listen for
                          </p>
                          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-5 text-slate-700">
                            {question.keyPointsToListenFor.map((point, pointIndex) => (
                              <li key={`${question.id}-key-point-${pointIndex}`}>
                                {point}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-indigo-50 px-2.5 py-1 font-medium text-indigo-700">
                          {QUESTION_CATEGORY_LABELS[question.category] || question.category}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
                          {QUESTION_SOURCE_LABELS[question.sourceType] || question.sourceType}
                        </span>
                        {question.selected && (
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                            Selected
                          </span>
                        )}
                      </div>
                      {question.sourceEvidence && (
                        <p className="mt-3 text-xs leading-5 text-slate-500">
                          Evidence: {question.sourceEvidence}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onSelect(
                          questionSet.id,
                          question.id,
                          !question.selected,
                        )}
                        disabled={mutationBusy}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        {question.selected ? 'Deselect' : 'Select'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(question.id)}
                        className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(questionSet.id, question.id)}
                        disabled={mutationBusy}
                        className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => moveQuestion(index, -1)}
                      disabled={mutationBusy || index === 0}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      onClick={() => moveQuestion(index, 1)}
                      disabled={mutationBusy || index === questions.length - 1}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      Move down
                    </button>
                  </div>
                </>
              )}
            </article>
          ))}
        </div>
      )}
    </article>
  )
}

export function QuestionSetsSection({ candidateId, candidateName, resumes }) {
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [generateOpen, setGenerateOpen] = useState(false)
  const [printQuestionSetId, setPrintQuestionSetId] = useState('')
  const {
    questionSets,
    loading,
    error,
    unauthorized,
    mutationBusy,
    mutationError,
    mutationSuccess,
    refresh,
    generate,
    add,
    edit,
    remove,
    setSelected,
    reorder,
  } = useQuestionSets(candidateId)
  const printQuestionSet = questionSets.find(
    (questionSet) => questionSet.id === printQuestionSetId,
  )

  useEffect(() => {
    if (!printQuestionSet) {
      return undefined
    }

    const printTimer = window.setTimeout(() => {
      window.print()
      setPrintQuestionSetId('')
    }, 0)

    return () => window.clearTimeout(printTimer)
  }, [printQuestionSet])

  useEffect(() => {
    if (!unauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [logout, navigate, unauthorized])

  async function handleGenerate(values) {
    const success = await generate(values)
    if (success) {
      setGenerateOpen(false)
    }
    return success
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Question Sets</h2>
          <p className="mt-1 text-sm text-slate-500">
            Generate and manage interview questions for this candidate
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={loading || mutationBusy}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setGenerateOpen((open) => !open)}
            disabled={mutationBusy}
            className="rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            Generate set
          </button>
        </div>
      </div>

      {(mutationError || mutationSuccess) && (
        <div
          role={mutationError ? 'alert' : 'status'}
          className={`border-b px-5 py-3 text-sm sm:px-6 ${
            mutationError
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {mutationError || mutationSuccess}
        </div>
      )}

      {generateOpen && (
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-5 sm:px-6">
          <GenerateQuestionSetForm
            resumes={resumes}
            mutationBusy={mutationBusy}
            onGenerate={handleGenerate}
          />
        </div>
      )}

      {loading ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          Loading question sets...
        </div>
      ) : error ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm text-slate-600">{error}</p>
          <button
            type="button"
            onClick={refresh}
            className="mt-4 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : questionSets.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-900">
            No question sets yet
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Generate a set using a resume and role context.
          </p>
        </div>
      ) : (
        <div className="space-y-5 px-5 py-5 sm:px-6">
          {questionSets.map((questionSet) => (
            <QuestionSetCard
              key={questionSet.id}
              questionSet={questionSet}
              mutationBusy={mutationBusy}
              onAdd={add}
              onEdit={edit}
              onDelete={remove}
              onSelect={setSelected}
              onReorder={reorder}
              onPrint={setPrintQuestionSetId}
            />
          ))}
        </div>
      )}
      {printQuestionSet && createPortal(
        <div className="print-document">
          <header className="print-header">
            <h1>Interview Questions</h1>
            <p><strong>Candidate:</strong> {candidateName || 'Candidate'}</p>
            <p><strong>Job title:</strong> {printQuestionSet.jobTitle}</p>
          </header>
          <ol>
            {[...printQuestionSet.questions]
              .sort((left, right) => left.displayOrder - right.displayOrder)
              .map((question, index) => (
                <li className="print-question" key={question.id}>
                  <h2>{index + 1}. {question.questionText}</h2>
                  {Array.isArray(question.keyPointsToListenFor)
                    && question.keyPointsToListenFor.length > 0 && (
                    <div className="print-key-points">
                      <strong>Key points to listen for</strong>
                      <ul>
                        {question.keyPointsToListenFor.map((point, pointIndex) => (
                          <li key={`${question.id}-print-point-${pointIndex}`}>
                            {point}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
          </ol>
        </div>,
        document.body,
      )}
    </section>
  )
}
