export const CANDIDATE_STATUS_LABELS = {
  NEW: 'New',
  RESUME_REVIEWED: 'Resume reviewed',
  HR_SCREENING: 'HR screening',
  SHORTLISTED: 'Shortlisted',
  TECHNICAL_ROUND: 'Technical round',
  ON_HOLD: 'On hold',
  REJECTED: 'Rejected',
  HIRED: 'Hired',
}

export const CANDIDATE_STATUSES = [
  'NEW',
  'RESUME_REVIEWED',
  'HR_SCREENING',
  'SHORTLISTED',
  'TECHNICAL_ROUND',
  'ON_HOLD',
  'REJECTED',
  'HIRED',
]

export const CANDIDATE_STATUS_STYLES = {
  NEW: 'bg-sky-50 text-sky-700 ring-sky-200',
  RESUME_REVIEWED: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  HR_SCREENING: 'bg-violet-50 text-violet-700 ring-violet-200',
  SHORTLISTED: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  TECHNICAL_ROUND: 'bg-amber-50 text-amber-700 ring-amber-200',
  ON_HOLD: 'bg-slate-100 text-slate-700 ring-slate-200',
  REJECTED: 'bg-rose-50 text-rose-700 ring-rose-200',
  HIRED: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
}

export function formatCandidateDate(value) {
  if (!value) {
    return '—'
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
  }).format(date)
}
