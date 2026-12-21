import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CandidateStatusBadge } from '../components/dashboard/CandidateStatusBadge'
import { useAuth } from '../hooks/useAuth'
import { useCandidateList } from '../hooks/useCandidateList'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import {
  connectDriveFolder,
  fetchDriveFolderStatus,
  syncDriveFolder,
} from '../services/drive-folder-sync'
import {
  CANDIDATE_STATUSES,
  CANDIDATE_STATUS_LABELS,
  formatCandidateDate,
} from '../utils/candidates'

const PAGE_SIZE = 20

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
        d="m21 21-4.35-4.35m2.1-5.4a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z"
      />
    </svg>
  )
}

function LoadingState() {
  return (
    <div className="flex min-h-[320px] items-center justify-center">
      <div className="text-center">
        <span className="mx-auto block h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-700" />
        <p className="mt-3 text-sm text-slate-500">Loading candidates...</p>
      </div>
    </div>
  )
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-rose-50 text-rose-700">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
            d="M12 9v4m0 4h.01M10.3 3.9 2.2 18a2 2 0 0 0 1.73 3h16.14a2 2 0 0 0 1.73-3L13.7 3.9a2 2 0 0 0-3.4 0Z"
          />
        </svg>
      </div>
      <h2 className="mt-4 text-sm font-semibold text-slate-950">
        Candidates could not be loaded
      </h2>
      <p className="mt-2 text-sm text-slate-600">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800"
      >
        Try again
      </button>
    </div>
  )
}

function EmptyState({ hasFilters, onReset }) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-500">
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
            d="M15 19.5a6 6 0 0 0-12 0m12 0a6 6 0 0 1 12 0m-12 0H3m12 0h6M9 11.25a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Zm9-2.25a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
          />
        </svg>
      </div>
      <h2 className="mt-4 text-sm font-semibold text-slate-950">
        {hasFilters ? 'No matching candidates' : 'No candidates yet'}
      </h2>
      <p className="mt-2 text-sm text-slate-500">
        {hasFilters
          ? 'Try changing your search or status filter.'
          : 'Candidate records will appear here when they are added.'}
      </p>
      {hasFilters && (
        <button
          type="button"
          onClick={onReset}
          className="mt-5 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Reset filters
        </button>
      )}
    </div>
  )
}

function CandidateRow({ candidate }) {
  return (
    <tr className="hover:bg-slate-50">
      <td className="whitespace-nowrap px-6 py-4">
        <Link
          to={`/candidates/${candidate.id}/workspace`}
          className="text-sm font-semibold text-indigo-700 hover:text-indigo-900"
        >
          {candidate.fullName}
        </Link>
      </td>
      <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600">
        {candidate.email || '—'}
      </td>
      <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600">
        {candidate.phone || '—'}
      </td>
      <td className="whitespace-nowrap px-6 py-4">
        <CandidateStatusBadge status={candidate.currentStatus} />
      </td>
      <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600">
        {formatCandidateDate(candidate.createdAt)}
      </td>
      {/* <td className="whitespace-nowrap px-6 py-4">
        <div className="flex items-center justify-end gap-4">
          <Link
            to={`/candidates/${candidate.id}`}
            className="text-sm font-semibold text-slate-600 hover:text-slate-950"
          >
            Full details
          </Link>
        </div>
      </td> */}
    </tr>
  )
}

function CandidateCard({ candidate }) {
  return (
    <article className="px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Link
            to={`/candidates/${candidate.id}/workspace`}
            className="text-sm font-semibold text-indigo-700 hover:text-indigo-900"
          >
            {candidate.fullName}
          </Link>
          <p className="mt-1 text-sm text-slate-600">
            {candidate.email || '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {candidate.phone || '—'}
          </p>
        </div>
        <CandidateStatusBadge status={candidate.currentStatus} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Added {formatCandidateDate(candidate.createdAt)}
        </p>
        {/* <div className="flex items-center gap-4">
          <Link
            to={`/candidates/${candidate.id}`}
            className="text-sm font-semibold text-slate-600 hover:text-slate-950"
          >
            Full details
          </Link>
        </div> */}
      </div>
    </article>
  )
}

export function CandidatesPage() {
  const navigate = useNavigate()
  const { logout } = useAuth()
  const [searchInput, setSearchInput] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [driveStatus, setDriveStatus] = useState(null)
  const [driveStatusError, setDriveStatusError] = useState('')
  const [showDriveForm, setShowDriveForm] = useState(false)
  const [driveFolderUrl, setDriveFolderUrl] = useState('')
  const [driveActionError, setDriveActionError] = useState('')
  const [driveBusy, setDriveBusy] = useState(false)
  const [syncingConnectionId, setSyncingConnectionId] = useState('')
  const debouncedSearch = useDebouncedValue(searchInput)
  const {
    candidates,
    pagination,
    loading,
    error,
    unauthorized,
    refresh,
  } = useCandidateList({
    page,
    limit: PAGE_SIZE,
    search: debouncedSearch.trim(),
    status,
  })

  useEffect(() => {
    if (!unauthorized) {
      return
    }

    logout()
    navigate('/login', { replace: true })
  }, [logout, navigate, unauthorized])

  useEffect(() => {
    let active = true
    fetchDriveFolderStatus()
      .then((result) => {
        if (active) {
          setDriveStatus(result)
          setDriveStatusError('')
        }
      })
      .catch((requestError) => {
        if (!active) return
        if (requestError.response?.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return
        }
        setDriveStatusError(
          requestError.response?.data?.message
            || requestError.message
            || 'Drive folder status could not be loaded.',
        )
      })
    return () => {
      active = false
    }
  }, [logout, navigate])

  function applyDriveSyncResult(sync) {
    setDriveStatus((current) => current
      ? {
          ...current,
          connections: [
            sync.connection,
            ...current.connections.filter(
              (connection) => connection.id !== sync.connection.id,
            ),
          ],
        }
      : current)
    refresh()
  }

  async function handleConnectDriveFolder(event) {
    event.preventDefault()
    setDriveBusy(true)
    setDriveActionError('')
    try {
      const result = await connectDriveFolder(driveFolderUrl.trim())
      applyDriveSyncResult(result)
      setDriveFolderUrl('')
      setShowDriveForm(false)
    } catch (requestError) {
      setDriveActionError(
        requestError.response?.data?.message
          || requestError.message
          || 'The Drive folder could not be connected.',
      )
    } finally {
      setDriveBusy(false)
    }
  }

  async function handleSyncDriveFolder(connectionId) {
    setSyncingConnectionId(connectionId)
    setDriveActionError('')
    try {
      const result = await syncDriveFolder(connectionId)
      applyDriveSyncResult(result)
    } catch (requestError) {
      setDriveActionError(
        requestError.response?.data?.message
          || requestError.message
          || 'The Drive folder could not be synchronized.',
      )
    } finally {
      setSyncingConnectionId('')
    }
  }

  function resetFilters() {
    setSearchInput('')
    setStatus('')
    setPage(1)
  }

  function handleSearchChange(event) {
    setSearchInput(event.target.value)
    setPage(1)
  }

  function handleStatusChange(event) {
    setStatus(event.target.value)
    setPage(1)
  }

  const hasFilters = Boolean(searchInput.trim() || status)
  const totalPages = pagination?.totalPages ?? 0
  const totalCandidates = pagination?.total ?? 0
  const currentPage = pagination?.page ?? page

  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            Candidates
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Manage and track your candidates.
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
              setShowDriveForm((visible) => !visible)
              setDriveActionError('')
            }}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-indigo-300 bg-white px-4 text-sm font-semibold text-indigo-800 hover:bg-indigo-50"
          >
            Add via Drive Folder
          </button>
        </div>
      </div>

      {(showDriveForm || driveStatusError || (driveStatus?.connections?.length ?? 0) > 0) && (
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-950">
                Google Drive Folder Sync
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Share the folder with the VoiceAI Google service account as a Viewer.
                New PDF and DOCX resumes will be imported automatically.
              </p>
              {driveStatus?.sharingEmail && (
                <p className="mt-2 break-all text-sm font-medium text-indigo-800">
                  Share with: {driveStatus.sharingEmail}
                </p>
              )}
              {driveStatus && !driveStatus.configured && (
                <p className="mt-2 text-sm text-amber-700">
                  Drive folder import is not configured on the server. Ask an administrator to configure the service account.
                </p>
              )}
            </div>
            {!showDriveForm && (
              <button
                type="button"
                onClick={() => setShowDriveForm(true)}
                className="h-10 shrink-0 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Connect folder
              </button>
            )}
          </div>

          {showDriveForm && (
            <form
              onSubmit={handleConnectDriveFolder}
              className="mt-4 flex flex-col gap-3 sm:flex-row"
            >
              <label className="sr-only" htmlFor="drive-folder-url">
                Google Drive folder link
              </label>
              <input
                id="drive-folder-url"
                type="url"
                required
                value={driveFolderUrl}
                onChange={(event) => setDriveFolderUrl(event.target.value)}
                placeholder="Paste a Google Drive folder link"
                className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 px-4 text-sm text-slate-950 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
              />
              <button
                type="submit"
                disabled={driveBusy || driveStatus?.configured === false}
                className="h-11 shrink-0 rounded-xl bg-indigo-700 px-4 text-sm font-semibold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {driveBusy ? 'Connecting and syncing…' : 'Connect and sync'}
              </button>
            </form>
          )}

          {(driveActionError || driveStatusError) && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {driveActionError || driveStatusError}
            </p>
          )}

          {driveStatus?.connections?.map((connection) => (
            <article
              key={connection.id}
              className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-slate-950">
                    {connection.folderName}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Last successful sync: {connection.lastSuccessfulSyncAt
                      ? new Date(connection.lastSuccessfulSyncAt).toLocaleString()
                      : 'Not synced yet'}
                  </p>
                  {connection.lastSyncResult && (
                    <p className="mt-1 text-xs text-slate-600">
                      Last result: {connection.lastSyncResult.imported} imported,{' '}
                      {connection.lastSyncResult.skipped} skipped,{' '}
                      {connection.lastSyncResult.failed} failed
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleSyncDriveFolder(connection.id)}
                  disabled={Boolean(syncingConnectionId)}
                  className="h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {syncingConnectionId === connection.id ? 'Syncing…' : 'Sync now'}
                </button>
              </div>
              {connection.lastSyncResult?.files?.some((file) => file.status === 'failed') && (
                <ul className="mt-3 space-y-1 border-t border-slate-200 pt-3">
                  {connection.lastSyncResult.files
                    .filter((file) => file.status === 'failed')
                    .map((file, index) => (
                      <li
                        key={`${file.fileName}-${index}`}
                        className="break-words text-xs text-rose-700"
                      >
                        {file.fileName}: {file.message}
                      </li>
                    ))}
                </ul>
              )}
            </article>
          ))}
        </section>
      )}

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
              <SearchIcon />
            </span>
            <input
              type="search"
              value={searchInput}
              onChange={handleSearchChange}
              placeholder="Search name, email or phone"
              className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
            />
          </div>
          <select
            value={status}
            onChange={handleStatusChange}
            aria-label="Filter candidates by status"
            className="h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-indigo-600 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="">All Statuses</option>
            {CANDIDATE_STATUSES.map((candidateStatus) => (
              <option key={candidateStatus} value={candidateStatus}>
                {CANDIDATE_STATUS_LABELS[candidateStatus]}
              </option>
            ))}
          </select>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>

        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : candidates.length === 0 ? (
          <EmptyState hasFilters={hasFilters} onReset={resetFilters} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="min-w-full divide-y divide-slate-200">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-6 py-3">Candidate</th>
                    <th className="px-6 py-3">Email</th>
                    <th className="px-6 py-3">Phone</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Date added</th>
                    {/* <th className="px-6 py-3 text-right">Actions</th> */}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidates.map((candidate) => (
                    <CandidateRow key={candidate.id} candidate={candidate} />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-slate-100 md:hidden">
              {candidates.map((candidate) => (
                <CandidateCard key={candidate.id} candidate={candidate} />
              ))}
            </div>
          </>
        )}

        {!loading && !error && pagination && (
          <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-sm text-slate-500">
              {totalCandidates} candidate{totalCandidates === 1 ? '' : 's'}
            </p>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <p className="text-sm text-slate-600">
                Page {currentPage} of {totalPages}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={currentPage <= 1}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => setPage((current) => current + 1)}
                  disabled={currentPage >= totalPages || totalPages === 0}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
