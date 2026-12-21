function sendNotFound(res) {
  return res.status(404).json({
    success: false,
    message: "Candidate, question set, assessment or assessment question not found"
  });
}

function createAssessmentController({ assessmentService }) {
  return {
    create: async (req, res, next) => {
      try {
        const assessment = await assessmentService.createAssessment({
          candidateId: req.validatedRequest.params.candidateId,
          questionSetId: req.body.questionSetId,
          userId: req.user.id,
          actor: req.user
        });
        if (!assessment) {
          return sendNotFound(res);
        }
        return res.status(201).json({
          success: true,
          data: { assessment }
        });
      } catch (error) {
        return next(error);
      }
    },

    list: async (req, res, next) => {
      try {
        const assessments = await assessmentService.listAssessments({
          candidateId: req.validatedRequest.params.candidateId
        });
        if (!assessments) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { assessments }
        });
      } catch (error) {
        return next(error);
      }
    },

    get: async (req, res, next) => {
      try {
        const assessment = await assessmentService.getAssessment(
          req.validatedRequest.params
        );
        if (!assessment) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { assessment }
        });
      } catch (error) {
        return next(error);
      }
    },

    updateQuestionStatus: async (req, res, next) => {
      try {
        const question = await assessmentService.updateQuestionStatus({
          ...req.validatedRequest.params,
          status: req.body.status,
          actor: req.user
        });
        if (!question) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { question }
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}

module.exports = createAssessmentController;
