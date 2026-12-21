function createCandidateController({
  candidateService,
  candidateActivityService
}) {
  function handleError(error, res, next) {
    if (error.code === "P2002" || error.code === "CANDIDATE_DUPLICATE") {
      return res.status(409).json({
        success: false,
        message: "A candidate with the provided email or phone and name already exists"
      });
    }

    return next(error);
  }

  function sendNotFound(res) {
    return res.status(404).json({
      success: false,
      message: "Candidate not found"
    });
  }

  return {
    create: async (req, res, next) => {
      try {
        const candidate = await candidateService.createCandidate(
          req.body,
          req.user.id,
          req.user
        );
        return res.status(201).json({
          success: true,
          data: { candidate }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    list: async (req, res, next) => {
      try {
        const result = await candidateService.listCandidates(req.validatedRequest.query);
        return res.status(200).json({
          success: true,
          data: result
        });
      } catch (error) {
        return next(error);
      }
    },

    getById: async (req, res, next) => {
      try {
        const candidate = await candidateService.getCandidateById(
          req.validatedRequest.params.id
        );

        if (!candidate) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { candidate }
        });
      } catch (error) {
        return next(error);
      }
    },

    activity: async (req, res, next) => {
      try {
        const activities = await candidateActivityService.listCandidateActivity(
          req.validatedRequest.params.id
        );

        if (!activities) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { activities }
        });
      } catch (error) {
        return next(error);
      }
    },

    update: async (req, res, next) => {
      try {
        const candidate = await candidateService.updateCandidate(
          req.validatedRequest.params.id,
          req.body,
          req.user
        );

        if (!candidate) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { candidate }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    updateStatus: async (req, res, next) => {
      try {
        const candidate = await candidateService.updateCandidateStatus(
          req.validatedRequest.params.id,
          req.body.currentStatus,
          req.user
        );

        if (!candidate) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { candidate }
        });
      } catch (error) {
        return next(error);
      }
    },

    archive: async (req, res, next) => {
      try {
        const candidate = await candidateService.archiveCandidate(
          req.validatedRequest.params.id
        );

        if (!candidate) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          message: "Candidate archived",
          data: { candidate }
        });
      } catch (error) {
        return next(error);
      }
    },

    restore: async (req, res, next) => {
      try {
        const candidate = await candidateService.restoreCandidate(
          req.validatedRequest.params.id
        );

        if (!candidate) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          message: "Candidate restored",
          data: { candidate }
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}

module.exports = createCandidateController;
