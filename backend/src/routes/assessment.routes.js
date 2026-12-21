const express = require("express");
const createAssessmentController =
  require("../controllers/assessment.controller");
const { createAuthenticate, requireRole } =
  require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const validateRequestPart = require("../middleware/validate-request-part");
const { createAuthService } = require("../services/auth.service");
const createAssessmentService = require("../services/assessment.service");
const { getJwtConfig } = require("../config/auth");
const {
  assessmentParamsSchema,
  assessmentQuestionParamsSchema,
  assessmentQuestionStatusRequestSchema,
  candidateParamsSchema,
  createAssessmentRequestSchema
} = require("../validators/assessment.validators");

function createAssessmentRoutes({
  prismaClient,
  jwtConfigProvider = getJwtConfig
}) {
  const router = express.Router({ mergeParams: true });
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const assessmentService = createAssessmentService({ prismaClient });
  const controller = createAssessmentController({ assessmentService });

  router.use(authenticate, requireRole("ADMIN", "HR"));
  router.post(
    "/",
    validateRequestPart("params", candidateParamsSchema),
    validateBody(createAssessmentRequestSchema),
    controller.create
  );
  router.get(
    "/",
    validateRequestPart("params", candidateParamsSchema),
    controller.list
  );
  router.get(
    "/:assessmentId",
    validateRequestPart("params", assessmentParamsSchema),
    controller.get
  );
  router.patch(
    "/:assessmentId/questions/:assessmentQuestionId/status",
    validateRequestPart("params", assessmentQuestionParamsSchema),
    validateBody(assessmentQuestionStatusRequestSchema),
    controller.updateQuestionStatus
  );

  return router;
}

module.exports = createAssessmentRoutes;
