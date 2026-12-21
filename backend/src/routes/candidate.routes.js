const express = require("express");
const createCandidateController = require("../controllers/candidate.controller");
const { createAuthenticate } = require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const validateRequestPart = require("../middleware/validate-request-part");
const { createAuthService } = require("../services/auth.service");
const createCandidateService = require("../services/candidate.service");
const {
  createCandidateActivityService
} = require("../services/candidate-activity.service");
const {
  candidateIdParamsSchema,
  createCandidateSchema,
  listCandidatesQuerySchema,
  updateCandidateSchema,
  updateCandidateStatusSchema
} = require("../validators/candidate.validators");

function createCandidateRoutes({ prismaClient, jwtConfigProvider }) {
  const router = express.Router();
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const candidateService = createCandidateService({ prismaClient });
  const candidateActivityService =
    createCandidateActivityService({ prismaClient });
  const controller = createCandidateController({
    candidateService,
    candidateActivityService
  });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const validateId = validateRequestPart("params", candidateIdParamsSchema);

  router.use(authenticate);
  router.post("/", validateBody(createCandidateSchema), controller.create);
  router.get(
    "/",
    validateRequestPart("query", listCandidatesQuerySchema),
    controller.list
  );
  router.get("/:id/activity", validateId, controller.activity);
  router.get("/:id", validateId, controller.getById);
  router.patch(
    "/:id/status",
    validateId,
    validateBody(updateCandidateStatusSchema),
    controller.updateStatus
  );
  router.patch(
    "/:id",
    validateId,
    validateBody(updateCandidateSchema),
    controller.update
  );
  router.delete("/:id", validateId, controller.archive);
  router.patch("/:id/restore", validateId, controller.restore);

  return router;
}

module.exports = createCandidateRoutes;
