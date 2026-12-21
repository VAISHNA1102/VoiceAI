const express = require("express");
const { createAuthenticate } = require("../middleware/auth.middleware");
const validateBody = require("../middleware/validate-body");
const { createGoogleDriveResumeImporter: createImporter } =
  require("../services/google-drive-resume-importer");
const { createAuthService } = require("../services/auth.service");
const { previewResumeFile } = require("../services/resume.service");
const { extractResumeText } = require("../utils/resume-extraction");
const { getJwtConfig } = require("../config/auth");
const { importDriveResumeSchema } = require("../validators/resume.validators");

function createDriveResumePreviewRoutes({
  prismaClient,
  jwtConfigProvider = getJwtConfig,
  driveResumeImporter = createImporter(),
  resumeTextExtractor = extractResumeText
}) {
  const router = express.Router();
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const validateImportBody = validateBody(importDriveResumeSchema);

  router.use(authenticate);
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    return next();
  });
  router.post("/drive-preview", validateImportBody, async (req, res, next) => {
    try {
      const file = await driveResumeImporter(req.body.driveUrl);
      const candidateDetails = await previewResumeFile(file, resumeTextExtractor);

      return res.status(200).json({
        success: true,
        data: { candidateDetails }
      });
    } catch (error) {
      if (error.statusCode && error.publicMessage) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.publicMessage
        });
      }
      return next(error);
    }
  });

  return router;
}

module.exports = createDriveResumePreviewRoutes;
