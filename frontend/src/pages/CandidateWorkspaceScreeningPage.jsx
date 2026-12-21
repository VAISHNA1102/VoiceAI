import { useOutletContext, useParams } from 'react-router-dom'
import { QuestionSetsSection } from '../components/candidates/QuestionSetsSection'

export function CandidateWorkspaceScreeningPage() {
  const { candidateId } = useParams()
  const { candidate, resumes } = useOutletContext()

  return (
    <div className="min-w-0">
      <QuestionSetsSection
        candidateId={candidateId}
        candidateName={candidate.fullName}
        resumes={resumes}
      />
    </div>
  )
}
