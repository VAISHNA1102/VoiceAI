const express = require("express");
const createResumeController = require("../controllers/resume.controller");
const { createAuthenticate } = require("../middleware/auth.middleware");
const { createResumeUpload } = require("../middleware/resume-upload");
const validateBody = require("../middleware/validate-body");
const validateRequestPart = require("../middleware/validate-request-part");
const { createAuthService } = require("../services/auth.service");
const createLocalResumeStorage = require("../services/storage/local-resume-storage");
const {
  createGoogleDriveResumeImporter
} = require("../services/google-drive-resume-importer");
const createResumeService = require("../services/resume.service");
const createResumeProfileRoutes = require("./resume-profile.routes");
const { getJwtConfig } = require("../config/auth");
const {
  candidateResumeParamsSchema,
  importDriveResumeSchema,
  resumeParamsSchema
} = require("../validators/resume.validators");

function createResumeRoutes({
  prismaClient,
  jwtConfigProvider = getJwtConfig,
  fileStorage = createLocalResumeStorage(),
  textExtractor,
  profileParser = null,
  profileProcessingTimeoutMs,
  driveResumeImporter = createGoogleDriveResumeImporter()
}) {
  const router = express.Router({ mergeParams: true });
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const resumeService = createResumeService({
    prismaClient,
    fileStorage,
    textExtractor
  });
  const controller = createResumeController({
    resumeService,
    driveResumeImporter
  });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const validateCandidate = validateRequestPart(
    "params",
    candidateResumeParamsSchema
  );
  const validateResume = validateRequestPart("params", resumeParamsSchema);
  const validateImportBody = validateBody(importDriveResumeSchema);

  router.use(authenticate);
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    return next();
  });

  router.post("/", validateCandidate, createResumeUpload(), controller.upload);
  router.post(
    "/import-drive",
    validateCandidate,
    validateImportBody,
    controller.importFromDrive
  );
  router.get("/", validateCandidate, controller.list);
  router.get("/:resumeId", validateResume, controller.getById);
  router.get("/:resumeId/download", validateResume, controller.download);
  router.use(
    "/:resumeId/profile",
    createResumeProfileRoutes({
      prismaClient,
      profileParser,
      processingTimeoutMs: profileProcessingTimeoutMs
    })
  );

  return router;
}

module.exports = createResumeRoutes;
