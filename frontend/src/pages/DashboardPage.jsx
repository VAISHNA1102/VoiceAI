import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { StatCard } from '../components/dashboard/StatCard'
import { RecentCandidates } from '../components/dashboard/RecentCandidates'
import { useAuth } from '../hooks/useAuth'
import { useCandidates } from '../hooks/useCandidates'
import {
  previewResumeFromDrive,
  setPendingDriveResumeDraft,
} from '../services/resumes'

const EMPTY_DRIVE_CANDIDATE = { driveUrl: '' }

function UsersIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M15 19.5a6 6 0 0 0-12 0m12 0a6 6 0 0 1 12 0m-12 0H3m12 0h6M9 11.25a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Zm9-2.25a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
    </svg>
  )
}

function ActiveIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="m8.25 12.75 2.25 2.25 5.25-5.25M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
    </svg>
  )
}

function HiredIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M16.5 18.75h-9m9 0a2.25 2.25 0 0 0 2.25-2.25V8.25A2.25 2.25 0 0 0 18.75 6h-13.5A2.25 2.25 0 0 0 3 8.25v8.25A2.25 2.25 0 0 0 5.25 18.75m9 0v1.5h-4.5v-1.5M8.25 6V4.5h7.5V6m-7.5 7.5h7.5" />
    </svg>
  )
}

function RejectedIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm3.75-12.75-7.5 7.5m0-7.5 7.5 7.5" />
    </svg>
  )
}

function DashboardLoading() {
  return (
    <div className="flex min-h-[420px] items-center justify-center">
      <div className="text-center">
        <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />
        <p className="mt-3 text-sm text-slate-500">Loading candidates...</p>
      </div>
    </div>
  )
}

export function DashboardPage() {
  const { candidates, loading, error, refresh } = useCandidates()
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [driveDialogOpen, setDriveDialogOpen] = useState(false)
  const [driveCandidate, setDriveCandidate] = useState(EMPTY_DRIVE_CANDIDATE)
  const [driveImportBusy, setDriveImportBusy] = useState(false)
  const [driveImportError, setDriveImportError] = useState('')

  useEffect(() => {
    if (!driveDialogOpen) return undefined

    function handleEscape(event) {
      if (event.key === 'Escape' && !driveImportBusy) {
        setDriveDialogOpen(false)
      }
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [driveDialogOpen, driveImportBusy])

  async function handleDriveImport(event) {
    event.preventDefault()
    if (driveImportBusy) return

    const driveUrl = driveCandidate.driveUrl.trim()
    if (!driveUrl) {
      setDriveImportError('Enter a Google Drive or Google Docs link.')
      return
    }

    setDriveImportBusy(true)
    setDriveImportError('')

    try {
      const candidateDetails = await previewResumeFromDrive(driveUrl)
      setPendingDriveResumeDraft({ driveUrl, candidateDetails })
      navigate('/candidates/new')
    } catch (requestError) {
      if (requestError?.response?.status === 401) {
        logout()
        navigate('/login', { replace: true })
        return
      }
      const message = requestError?.response?.data?.message
        || requestError?.message
        || 'The Drive resume could not be parsed.'
      setDriveImportError(message)
    } finally {
      setDriveImportBusy(false)
    }
  }

  function closeDriveDialog() {
    if (!driveImportBusy) {
      setDriveDialogOpen(false)
      setDriveCandidate(EMPTY_DRIVE_CANDIDATE)
      setDriveImportError('')
    }
  }

  if (loading) {
    return <DashboardLoading />
  }

  if (error) {
    return (
      <section className="mx-auto max-w-xl rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-rose-50 text-rose-700">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M12 9v4m0 4h.01M10.3 3.9 2.2 18a2 2 0 0 0 1.73 3h16.14a2 2 0 0 0 1.73-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          </svg>
        </div>
        <h2 className="mt-4 text-lg font-semibold text-slate-950">
          Candidates could not be loaded
        </h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{error}</p>
        <button
          type="button"
          onClick={refresh}
          className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
        >
          Try again
        </button>
      </section>
    )
  }

  const totalCandidates = candidates.length
  const hiredCandidates = candidates.filter(
    (candidate) => candidate.currentStatus === 'HIRED'
  ).length
  const rejectedCandidates = candidates.filter(
    (candidate) => candidate.currentStatus === 'REJECTED'
  ).length
  const activeCandidates = candidates.filter(
    (candidate) => candidate.currentStatus !== 'HIRED'
      && candidate.currentStatus !== 'REJECTED'
  ).length

  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-indigo-700">HR workspace</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            Candidate overview
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Track candidate progress and recent activity.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={refresh}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
          <Link
            to="/candidates/new"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800"
          >
            Add Candidate
          </Link>
          <button
            type="button"
            onClick={() => {
              setDriveImportError('')
              setDriveDialogOpen(true)
            }}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-indigo-300 bg-white px-4 text-sm font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
          >
            Add via Drive Link
          </button>
        </div>
      </div>

      {driveDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="drive-import-title"
            className="my-auto w-full max-w-xl rounded-2xl bg-white p-5 shadow-xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-indigo-700">Add via Drive Link</p>
                <h2 id="drive-import-title" className="mt-1 text-xl font-semibold text-slate-950">
                  Import a resume from Google Drive
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDriveDialog}
                disabled={driveImportBusy}
                aria-label="Close dialog"
                className="rounded-lg px-2 py-1 text-xl leading-none text-slate-500 hover:bg-slate-100 disabled:opacity-50"
              >
                ×
              </button>
            </div>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Paste a link to a PDF/DOCX file or Google Docs document. Set access to
              “Anyone with the link can view”. We’ll extract suggested details for
              you to review before a candidate is created. PDF/DOCX files up to 5 MB are supported.
            </p>
            {driveImportError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {driveImportError}
              </p>
            )}
            <form onSubmit={handleDriveImport} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Google Drive link
                <input
                  required
                  type="url"
                  value={driveCandidate.driveUrl}
                  onChange={(event) => setDriveCandidate((current) => ({
                    ...current,
                    driveUrl: event.target.value,
                  }))}
                  placeholder="https://drive.google.com/file/d/..."
                  className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
                />
              </label>
              <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeDriveDialog}
                  disabled={driveImportBusy}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-300 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={driveImportBusy}
                  className="inline-flex h-11 items-center justify-center rounded-xl bg-indigo-700 px-5 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {driveImportBusy
                    ? 'Reading resume...'
                    : 'Review extracted details'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total Candidates"
          count={totalCandidates}
          icon={<UsersIcon />}
          accent="indigo"
        />
        <StatCard
          title="Active Candidates"
          count={activeCandidates}
          icon={<ActiveIcon />}
          accent="sky"
        />
        <StatCard
          title="Hired Candidates"
          count={hiredCandidates}
          icon={<HiredIcon />}
          accent="emerald"
        />
        <StatCard
          title="Rejected Candidates"
          count={rejectedCandidates}
          icon={<RejectedIcon />}
          accent="rose"
        />
      </section>

      <div className="mt-6">
        <RecentCandidates candidates={candidates} />
      </div>
    </div>
  )
}
