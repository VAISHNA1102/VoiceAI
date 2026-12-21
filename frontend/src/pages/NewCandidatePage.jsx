import { useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { createCandidate } from '../services/candidates'
import {
  clearPendingDriveResumeDraft,
  getPendingDriveResumeDraft,
  importResumeFromDrive,
  uploadResume,
} from '../services/resumes'
import {
  CANDIDATE_STATUSES,
  CANDIDATE_STATUS_LABELS,
} from '../utils/candidates'

const MAX_RESUME_SIZE = 5 * 1024 * 1024
const RESUME_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
}

function getErrorMessage(error) {
  if (!axios.isAxiosError(error)) {
    return error?.message || 'Unable to create the candidate.'
  }

  if (!error.response) {
    return 'Unable to reach the server. Check your connection and try again.'
  }

  const data = error.response.data
  if (data?.errors?.[0]?.message) {
    return data.errors[0].message
  }
  if (data?.message) {
    return data.message
  }

  return 'Unable to create the candidate.'
}

function validateResume(file) {
  if (!file) {
    return ''
  }

  const extension = file.name.split('.').pop()?.toLowerCase()
  const expectedExtension = RESUME_TYPES[file.type]

  if (!expectedExtension || extension !== expectedExtension) {
    return 'Resume must be a PDF or DOCX file.'
  }

  if (file.size > MAX_RESUME_SIZE) {
    return 'Resume must be 5 MB or smaller.'
  }

  return ''
}

function validateForm(values) {
  const errors = {}
  const fullName = values.fullName.trim()
  const email = values.email.trim()
  const phone = values.phone.trim()

  if (fullName.length < 2 || fullName.length > 150) {
    errors.fullName = 'Full name must be between 2 and 150 characters.'
  }

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.'
  }

  if (phone.length > 32) {
    errors.phone = 'Phone number must be 32 characters or fewer.'
  }

  const resumeError = validateResume(values.resume)
  if (resumeError) {
    errors.resume = resumeError
  }

  return errors
}

export function NewCandidatePage() {
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [driveResumeDraft] = useState(() => getPendingDriveResumeDraft())
  const [values, setValues] = useState(() => ({
    fullName: driveResumeDraft?.candidateDetails.fullName || '',
    email: driveResumeDraft?.candidateDetails.email || '',
    phone: driveResumeDraft?.candidateDetails.phone || '',
    currentStatus: 'NEW',
    resume: null,
  }))
  const [errors, setErrors] = useState({})
  const [apiError, setApiError] = useState('')
  const [partialSuccess, setPartialSuccess] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isRetryingResume, setIsRetryingResume] = useState(false)

  useEffect(() => {
    if (driveResumeDraft) {
      clearPendingDriveResumeDraft()
    }
  }, [driveResumeDraft])

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setErrors((current) => ({ ...current, [field]: undefined }))
    setApiError('')
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0] || null
    updateField('resume', file)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setApiError('')

    const validationErrors = validateForm(values)
    setErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) {
      return
    }

    setIsSubmitting(true)
    let createdCandidate

    try {
      const candidateData = {
        fullName: values.fullName.trim(),
        currentStatus: values.currentStatus,
      }
      if (values.email.trim()) {
        candidateData.email = values.email.trim().toLowerCase()
      }
      if (values.phone.trim()) {
        candidateData.phone = values.phone.trim()
      }

      createdCandidate = await createCandidate(candidateData)

      if (values.resume || driveResumeDraft?.driveUrl) {
        try {
          if (driveResumeDraft?.driveUrl) {
            await importResumeFromDrive({
              candidateId: createdCandidate.id,
              driveUrl: driveResumeDraft.driveUrl,
            })
          } else {
            await uploadResume(createdCandidate.id, values.resume)
          }
        } catch (resumeError) {
          setPartialSuccess({
            candidateId: createdCandidate.id,
            message: getErrorMessage(resumeError),
            driveUrl: driveResumeDraft?.driveUrl || '',
          })
          return
        }
      }

      navigate(
        `/candidates/${createdCandidate.id}/workspace/overview`,
        { replace: true },
      )
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        logout()
        navigate('/login', { replace: true })
        return
      }

      setApiError(getErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  async function retryDriveResumeImport() {
    if (!partialSuccess?.driveUrl || isRetryingResume) {
      return
    }

    setIsRetryingResume(true)
    try {
      await importResumeFromDrive({
        candidateId: partialSuccess.candidateId,
        driveUrl: partialSuccess.driveUrl,
      })
      navigate(
        `/candidates/${partialSuccess.candidateId}/workspace/overview`,
        { replace: true },
      )
    } catch (resumeError) {
      if (axios.isAxiosError(resumeError) && resumeError.response?.status === 401) {
        logout()
        navigate('/login', { replace: true })
        return
      }
      setPartialSuccess((current) => ({
        ...current,
        message: getErrorMessage(resumeError),
      }))
    } finally {
      setIsRetryingResume(false)
    }
  }

  if (partialSuccess) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-sm font-semibold text-amber-700">Candidate created</p>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">
          Candidate saved, resume upload incomplete
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          The candidate was created successfully, but the resume could not be
          uploaded. {partialSuccess.message}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          {partialSuccess.driveUrl && (
            <button
              type="button"
              onClick={retryDriveResumeImport}
              disabled={isRetryingResume}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {isRetryingResume ? 'Retrying import...' : 'Retry Resume Import'}
            </button>
          )}
          <Link
            to={`/candidates/${partialSuccess.candidateId}/workspace/resume`}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800"
          >
            Continue to Resume
          </Link>
          <Link
            to="/candidates"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Back to Candidates
          </Link>
        </div>
      </section>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        to="/candidates"
        className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"
      >
        <span aria-hidden="true">←</span>
        Back to Candidates
      </Link>

      <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        <div>
          <p className="text-sm font-semibold text-indigo-700">Add Candidate</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            Create a candidate
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {driveResumeDraft
              ? 'Review and edit the details extracted from the Drive resume. The candidate will be created only after you submit.'
              : 'Add candidate details now. A resume can be uploaded optionally.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-5">
          {driveResumeDraft && (
            <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
              The linked resume will be imported after you create this candidate. Confirm the extracted details before submitting.
            </p>
          )}
          {apiError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
            >
              {apiError}
            </div>
          )}

          <label className="block text-sm font-medium text-slate-700">
            Full name
            <input
              value={values.fullName}
              onChange={(event) => updateField('fullName', event.target.value)}
              maxLength={150}
              autoComplete="name"
              className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
              placeholder="Candidate full name"
            />
            {errors.fullName && (
              <span className="mt-2 block text-sm text-rose-600">
                {errors.fullName}
              </span>
            )}
          </label>

          <div className="grid gap-5 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Email
              <input
                value={values.email}
                onChange={(event) => updateField('email', event.target.value)}
                type="email"
                autoComplete="email"
                className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
                placeholder="candidate@example.com"
              />
              {errors.email && (
                <span className="mt-2 block text-sm text-rose-600">
                  {errors.email}
                </span>
              )}
            </label>

            <label className="block text-sm font-medium text-slate-700">
              Phone
              <input
                value={values.phone}
                onChange={(event) => updateField('phone', event.target.value)}
                maxLength={32}
                autoComplete="tel"
                className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
                placeholder="+1 555 0100"
              />
              {errors.phone && (
                <span className="mt-2 block text-sm text-rose-600">
                  {errors.phone}
                </span>
              )}
            </label>
          </div>

          <label className="block text-sm font-medium text-slate-700">
            Initial status
            <select
              value={values.currentStatus}
              onChange={(event) => updateField('currentStatus', event.target.value)}
              className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
            >
              {CANDIDATE_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {CANDIDATE_STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>

          {driveResumeDraft ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
              Resume selected from Google Drive (PDF/DOCX up to 5 MB)
            </div>
          ) : (
            <label className="block text-sm font-medium text-slate-700">
              Resume (optional)
              <input
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={handleFileChange}
                className="mt-2 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-4 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-indigo-700"
              />
              <span className="mt-2 block text-xs text-slate-500">
                PDF or DOCX, 5 MB or smaller.
              </span>
              {errors.resume && (
                <span className="mt-2 block text-sm text-rose-600">
                  {errors.resume}
                </span>
              )}
            </label>
          )}

          <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:justify-end">
            <Link
              to="/candidates"
              className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex h-11 items-center justify-center rounded-xl bg-indigo-700 px-5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? 'Creating candidate...' : 'Create Candidate'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
