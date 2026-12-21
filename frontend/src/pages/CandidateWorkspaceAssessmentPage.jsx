import { useOutletContext, useParams } from 'react-router-dom'
import { AssessmentsSection } from '../components/candidates/AssessmentsSection'

export function CandidateWorkspaceAssessmentPage() {
  const { candidateId } = useParams()
  const {
    selectedAssessmentId,
    setSelectedAssessmentId,
  } = useOutletContext()

  return (
    <div className="min-w-0">
      <AssessmentsSection
        candidateId={candidateId}
        showAudio={false}
        workspaceSelectedAssessmentId={selectedAssessmentId}
        onWorkspaceAssessmentSelected={setSelectedAssessmentId}
      />
    </div>
  )
}
