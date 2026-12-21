const { recordCandidateActivity } =
  require("./candidate-activity.service");

const ASSESSMENT_SELECT = {
  id: true,
  candidateId: true,
  questionSetId: true,
  createdById: true,
  hrFeedback: true,
  overallRating: true,
  ratingReason: true,
  createdAt: true,
  updatedAt: true,
  questions: {
    select: {
      id: true,
      interviewQuestionId: true,
      questionText: true,
      keyPointsToListenFor: true,
      questionAskedText: true,
      answerText: true,
      displayOrder: true,
      status: true,
      createdAt: true,
      updatedAt: true
    },
    orderBy: { displayOrder: "asc" }
  }
};

const ASSESSMENT_QUESTION_SELECT = {
  id: true,
  assessmentId: true,
  interviewQuestionId: true,
  questionText: true,
  keyPointsToListenFor: true,
  questionAskedText: true,
  answerText: true,
  displayOrder: true,
  status: true,
  createdAt: true,
  updatedAt: true
};

function createAssessmentService({ prismaClient }) {
  return {
    async createAssessment({ candidateId, questionSetId, userId, actor }) {
      return prismaClient.$transaction(async (transaction) => {
        const questionSet = await transaction.interviewQuestionSet.findFirst({
          where: { id: questionSetId, candidateId },
          select: {
            id: true,
            questions: {
              where: { selected: true },
              select: {
                id: true,
                questionText: true,
                keyPointsToListenFor: true,
                displayOrder: true
              },
              orderBy: { displayOrder: "asc" }
            }
          }
        });

        if (!questionSet) {
          return null;
        }

        const assessment = await transaction.assessment.create({
          data: {
            candidateId,
            questionSetId,
            createdById: userId,
            questions: {
              create: questionSet.questions.map((question) => ({
                interviewQuestionId: question.id,
                questionText: question.questionText,
                keyPointsToListenFor: question.keyPointsToListenFor,
                displayOrder: question.displayOrder
              }))
            }
          },
          select: ASSESSMENT_SELECT
        });

        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "ASSESSMENT_CREATED",
          description: "Assessment created",
          actor,
          metadata: {
            assessmentId: assessment.id,
            questionSetId,
            questionCount: questionSet.questions.length
          }
        });

        return assessment;
      });
    },

    async listAssessments({ candidateId }) {
      const candidate = await prismaClient.candidate.findUnique({
        where: { id: candidateId },
        select: { id: true }
      });
      if (!candidate) {
        return null;
      }

      return prismaClient.assessment.findMany({
        where: { candidateId },
        select: ASSESSMENT_SELECT,
        orderBy: { createdAt: "desc" }
      });
    },

    getAssessment({ candidateId, assessmentId }) {
      return prismaClient.assessment.findFirst({
        where: { id: assessmentId, candidateId },
        select: ASSESSMENT_SELECT
      });
    },

    async updateQuestionStatus({
      candidateId,
      assessmentId,
      assessmentQuestionId,
      status,
      actor
    }) {
      const assessment = await prismaClient.assessment.findFirst({
        where: { id: assessmentId, candidateId },
        select: { id: true }
      });
      if (!assessment) {
        return null;
      }

      return prismaClient.$transaction(async (transaction) => {
        const existing = await transaction.assessmentQuestion.findFirst({
          where: { id: assessmentQuestionId, assessmentId },
          select: { id: true, status: true }
        });
        if (!existing) {
          return null;
        }

        const updated = await transaction.assessmentQuestion.updateMany({
          where: { id: assessmentQuestionId, assessmentId },
          data: { status }
        });
        if (updated.count !== 1) {
          return null;
        }

        if (existing.status !== status) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "ASSESSMENT_QUESTION_STATUS_CHANGED",
            description: "Assessment question status changed",
            actor,
            metadata: {
              assessmentId,
              assessmentQuestionId,
              previousStatus: existing.status,
              newStatus: status
            }
          });
        }

        return transaction.assessmentQuestion.findFirst({
          where: { id: assessmentQuestionId, assessmentId },
          select: ASSESSMENT_QUESTION_SELECT
        });
      });
    }
  };
}

module.exports = createAssessmentService;

