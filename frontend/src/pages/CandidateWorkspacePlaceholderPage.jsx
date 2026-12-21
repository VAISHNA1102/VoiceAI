import { Link, useParams } from 'react-router-dom'

export function CandidateWorkspacePlaceholderPage({
  title,
  description,
  showLegacyLink = true,
}) {
  const { candidateId } = useParams()

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <h2 className="text-xl font-semibold tracking-tight text-slate-950">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
        {description}
      </p>
      {showLegacyLink && (
        <Link
          to={`/candidates/${candidateId}`}
          className="mt-5 inline-flex text-sm font-semibold text-indigo-700 hover:text-indigo-900"
        >
          Open the existing candidate details page
        </Link>
      )}
    </section>
  )
}
