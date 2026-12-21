import { Link } from 'react-router-dom'
import { CandidateStatusBadge } from './CandidateStatusBadge'
import { formatCandidateDate } from '../../utils/candidates'

export function RecentCandidates({ candidates }) {
  const recentCandidates = [...candidates]
    .sort((left, right) => {
      const leftDate = new Date(left.createdAt).getTime()
      const rightDate = new Date(right.createdAt).getTime()
      return rightDate - leftDate
    })
    .slice(0, 5)

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 sm:px-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Recent candidates</h2>
          <p className="mt-1 text-sm text-slate-500">
            Latest available candidate records
          </p>
        </div>
        <Link
          to="/candidates"
          className="text-sm font-semibold text-indigo-700 hover:text-indigo-900"
        >
          View all
        </Link>
      </div>

      {recentCandidates.length === 0 ? (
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
          <h3 className="mt-4 text-sm font-semibold text-slate-900">
            No candidates yet
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Candidate records will appear here when they are added.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="min-w-full divide-y divide-slate-200">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-6 py-3">Candidate</th>
                  <th className="px-6 py-3">Contact</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Date added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentCandidates.map((candidate) => (
                  <tr key={candidate.id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-6 py-4">
                      <p className="text-sm font-semibold text-slate-900">
                        {candidate.fullName}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="text-sm text-slate-700">
                        {candidate.email || '—'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {candidate.phone || '—'}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4">
                      <CandidateStatusBadge status={candidate.currentStatus} />
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-sm text-slate-600">
                      {formatCandidateDate(candidate.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-slate-100 md:hidden">
            {recentCandidates.map((candidate) => (
              <article key={candidate.id} className="px-5 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      {candidate.fullName}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {candidate.email || '—'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {candidate.phone || '—'}
                    </p>
                  </div>
                  <CandidateStatusBadge status={candidate.currentStatus} />
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  Added {formatCandidateDate(candidate.createdAt)}
                </p>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
