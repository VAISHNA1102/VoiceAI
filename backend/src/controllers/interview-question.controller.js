function handleError(error, res, next) {
  if (error.statusCode && error.publicMessage) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.publicMessage
    });
  }
  return next(error);
}

function sendNotFound(res) {
  return res.status(404).json({
    success: false,
    message: "Candidate, resume, question set or question not found"
  });
}

function createInterviewQuestionController({ interviewQuestionService }) {
  return {
    generate: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const questionSet = await interviewQuestionService.generateQuestionSet({
          candidateId,
          resumeId,
          userId: req.user.id,
          actor: req.user,
          roleContext: req.body
        });
        if (!questionSet) {
          return sendNotFound(res);
        }
        return res.status(201).json({
          success: true,
          data: { questionSet }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    list: async (req, res, next) => {
      try {
        const { candidateId } = req.validatedRequest.params;
        const questionSets = await interviewQuestionService.listQuestionSets({
          candidateId
        });
        if (!questionSets) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { questionSets }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    get: async (req, res, next) => {
      try {
        const questionSet = await interviewQuestionService.getQuestionSet(
          req.validatedRequest.params
        );
        if (!questionSet) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { questionSet }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    add: async (req, res, next) => {
      try {
        const question = await interviewQuestionService.addQuestion({
          ...req.validatedRequest.params,
          userId: req.user.id,
          actor: req.user,
          question: req.body
        });
        if (!question) {
          return sendNotFound(res);
        }
        return res.status(201).json({
          success: true,
          data: { question }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    edit: async (req, res, next) => {
      try {
        const question = await interviewQuestionService.editQuestion({
          ...req.validatedRequest.params,
          userId: req.user.id,
          actor: req.user,
          updates: req.body
        });
        if (!question) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { question }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    remove: async (req, res, next) => {
      try {
        const question = await interviewQuestionService.deleteQuestion(
          { ...req.validatedRequest.params, actor: req.user }
        );
        if (!question) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          message: "Question deleted",
          data: { question }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    setSelected: async (req, res, next) => {
      try {
        const question = await interviewQuestionService.setQuestionSelected({
          ...req.validatedRequest.params,
          selected: req.body.selected,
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
        return handleError(error, res, next);
      }
    },

    reorder: async (req, res, next) => {
      try {
        const questionSet = await interviewQuestionService.reorderQuestions({
          ...req.validatedRequest.params,
          questionIds: req.body.questionIds,
          actor: req.user
        });
        if (!questionSet) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { questionSet }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    }
  };
}

module.exports = createInterviewQuestionController;
