const PROFILE_RESPONSE_FIELDS = [
  "id",
  "resumeId",
  "processingStatus",
  "reviewStatus",
  "proposedProfile",
  "reviewedProfile",
  "provider",
  "model",
  "parserVersion",
  "schemaVersion",
  "attemptCount",
  "lastErrorCode",
  "processingStartedAt",
  "processedAt",
  "reviewedAt",
  "confirmedAt",
  "createdAt",
  "updatedAt"
];

function profileResponse(profile) {
  return Object.fromEntries(
    PROFILE_RESPONSE_FIELDS.map((field) => [field, profile[field]])
  );
}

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
    message: "Candidate or resume not found"
  });
}

function createResumeProfileController({ resumeProfileService }) {
  return {
    parse: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const { reprocess } = req.body;
        const result = await resumeProfileService.requestParsing({
          candidateId,
          resumeId,
          reprocess
        });

        if (!result) {
          return sendNotFound(res);
        }

        const statusCode = result.profile.processingStatus === "PROCESSING"
          ? 202
          : 200;
        return res.status(statusCode).json({
          success: true,
          data: {
            profile: profileResponse(result.profile),
            reused: result.reused
          }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    get: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const profile = await resumeProfileService.getProfile({
          candidateId,
          resumeId
        });
        if (!profile) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { profile: profileResponse(profile) }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    saveReview: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const profile = await resumeProfileService.saveReview({
          candidateId,
          resumeId,
          userId: req.user.id,
          actor: req.user,
          profile: req.body
        });
        if (!profile) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { profile: profileResponse(profile) }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    confirm: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const profile = await resumeProfileService.confirmProfile({
          candidateId,
          resumeId,
          userId: req.user.id,
          actor: req.user
        });
        if (!profile) {
          return sendNotFound(res);
        }
        return res.status(200).json({
          success: true,
          data: { profile: profileResponse(profile) }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    }
  };
}

module.exports = createResumeProfileController;
