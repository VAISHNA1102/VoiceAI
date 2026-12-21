import {
  CANDIDATE_STATUS_LABELS,
  CANDIDATE_STATUS_STYLES,
} from '../../utils/candidates'

export function CandidateStatusBadge({ status }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
        CANDIDATE_STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 ring-slate-200'
      }`}
    >
      {CANDIDATE_STATUS_LABELS[status] || status}
    </span>
  )
}
