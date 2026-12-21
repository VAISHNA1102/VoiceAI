const express = require("express");
const createResumeProfileController =
  require("../controllers/resume-profile.controller");
const { requireRole } = require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const validateRequestPart = require("../middleware/validate-request-part");
const createResumeProfileService = require("../services/resume-profile.service");
const {
  parseResumeProfileRequestSchema,
  resumeProfileParamsSchema,
  resumeProfileSchema
} = require("../validators/resume-profile.validators");

function createResumeProfileRoutes({
  prismaClient,
  profileParser = null,
  processingTimeoutMs
}) {
  const router = express.Router({ mergeParams: true });
  const service = createResumeProfileService({
    prismaClient,
    profileParser,
    processingTimeoutMs
  });
  const controller = createResumeProfileController({
    resumeProfileService: service
  });
  const validateParams = validateRequestPart(
    "params",
    resumeProfileParamsSchema
  );

  router.use(requireRole("ADMIN", "HR"));
  router.post(
    "/parse",
    validateParams,
    validateBody(parseResumeProfileRequestSchema),
    controller.parse
  );
  router.get("/", validateParams, controller.get);
  router.put(
    "/review",
    validateParams,
    validateBody(resumeProfileSchema),
    controller.saveReview
  );
  router.post("/confirm", validateParams, controller.confirm);

  return router;
}

module.exports = createResumeProfileRoutes;
