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
    message: "Candidate, assessment, audio note or extraction not found"
  });
}

function createInterviewExtractionController({ interviewExtractionService }) {
  return {
    start: async (req, res, next) => {
      try {
        const extraction = await interviewExtractionService.startExtraction(
          req.validatedRequest.params
        );
        if (!extraction) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { extraction }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    get: async (req, res, next) => {
      try {
        const extraction = await interviewExtractionService.getExtraction(
          req.validatedRequest.params
        );
        if (!extraction) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { extraction }
        });
      } catch (error) {
        return next(error);
      }
    },

    review: async (req, res, next) => {
      try {
        const extraction = await interviewExtractionService.reviewExtraction({
          ...req.validatedRequest.params,
          userId: req.user.id,
          actor: req.user,
          updates: req.body
        });
        if (!extraction) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { extraction }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    confirm: async (req, res, next) => {
      try {
        const extraction = await interviewExtractionService.confirmExtraction({
          ...req.validatedRequest.params,
          userId: req.user.id,
          actor: req.user
        });
        if (!extraction) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { extraction }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    }
  };
}

module.exports = createInterviewExtractionController;
