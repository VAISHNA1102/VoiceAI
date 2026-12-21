const express = require("express");
const createInterviewQuestionController =
  require("../controllers/interview-question.controller");
const { createAuthenticate, requireRole } =
  require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const validateRequestPart = require("../middleware/validate-request-part");
const { createAuthService } = require("../services/auth.service");
const createInterviewQuestionService =
  require("../services/interview-question.service");
const { getJwtConfig } = require("../config/auth");
const {
  addQuestionRequestSchema,
  candidateParamsSchema,
  editQuestionRequestSchema,
  generateQuestionSetParamsSchema,
  generateQuestionSetRequestSchema,
  questionParamsSchema,
  questionSetParamsSchema,
  reorderQuestionsRequestSchema,
  selectQuestionRequestSchema
} = require("../validators/interview-question.validators");

function createInterviewQuestionRoutes({
  prismaClient,
  jwtConfigProvider = getJwtConfig,
  questionGenerator = null,
  generationTimeoutMs
}) {
  const router = express.Router({ mergeParams: true });
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const service = createInterviewQuestionService({
    prismaClient,
    questionGenerator,
    generationTimeoutMs
  });
  const controller = createInterviewQuestionController({
    interviewQuestionService: service
  });

  router.use(authenticate, requireRole("ADMIN", "HR"));
  router.post(
    "/resumes/:resumeId/question-sets/generate",
    validateRequestPart("params", generateQuestionSetParamsSchema),
    validateBody(generateQuestionSetRequestSchema),
    controller.generate
  );
  router.get(
    "/question-sets",
    validateRequestPart("params", candidateParamsSchema),
    controller.list
  );
  router.get(
    "/question-sets/:questionSetId",
    validateRequestPart("params", questionSetParamsSchema),
    controller.get
  );
  router.post(
    "/question-sets/:questionSetId/questions",
    validateRequestPart("params", questionSetParamsSchema),
    validateBody(addQuestionRequestSchema),
    controller.add
  );
  router.patch(
    "/question-sets/:questionSetId/questions/:questionId",
    validateRequestPart("params", questionParamsSchema),
    validateBody(editQuestionRequestSchema),
    controller.edit
  );
  router.delete(
    "/question-sets/:questionSetId/questions/:questionId",
    validateRequestPart("params", questionParamsSchema),
    controller.remove
  );
  router.patch(
    "/question-sets/:questionSetId/questions/:questionId/selection",
    validateRequestPart("params", questionParamsSchema),
    validateBody(selectQuestionRequestSchema),
    controller.setSelected
  );
  router.patch(
    "/question-sets/:questionSetId/reorder",
    validateRequestPart("params", questionSetParamsSchema),
    validateBody(reorderQuestionsRequestSchema),
    controller.reorder
  );

  return router;
}

module.exports = createInterviewQuestionRoutes;
