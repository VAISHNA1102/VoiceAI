const express = require("express");
const createAssessmentAudioController =
  require("../controllers/assessment-audio.controller");
const { createAuthenticate, requireRole } =
  require("../middleware/auth.middleware");
const { createAssessmentAudioUpload } =
  require("../middleware/assessment-audio-upload");
const validateRequestPart = require("../middleware/validate-request-part");
const { createAuthService } = require("../services/auth.service");
const createLocalAudioStorage =
  require("../services/storage/local-audio-storage");
const createAssessmentAudioService =
  require("../services/assessment-audio.service");
const createInterviewExtractionService =
  require("../services/interview-extraction.service");
const createInterviewExtractionController =
  require("../controllers/interview-extraction.controller");
const { getJwtConfig } = require("../config/auth");
const {
  assessmentParamsSchema,
  assessmentAudioParamsSchema
} = require("../validators/assessment-audio.validators");
const {
  interviewExtractionParamsSchema,
  reviewInterviewExtractionRequestSchema
} = require("../validators/interview-extraction.validators");
const validateBody = require("../middleware/validate-body");

function createAssessmentAudioRoutes({
  prismaClient,
  jwtConfigProvider = getJwtConfig,
  audioStorage = createLocalAudioStorage(),
  maxFileSizeBytes,
  audioTranscriber = null,
  transcriptionTimeoutMs,
  interviewExtractor = null,
  interviewExtractionTimeoutMs
}) {
  const router = express.Router({ mergeParams: true });
  const authService = createAuthService({ prismaClient, jwtConfigProvider });
  const authenticate = createAuthenticate({ authService, jwtConfigProvider });
  const service = createAssessmentAudioService({
    prismaClient,
    fileStorage: audioStorage,
    transcriber: audioTranscriber,
    transcriptionTimeoutMs
  });
  const controller = createAssessmentAudioController({
    assessmentAudioService: service
  });
  const extractionService = createInterviewExtractionService({
    prismaClient,
    extractor: interviewExtractor,
    extractionTimeoutMs: interviewExtractionTimeoutMs
  });
  const extractionController = createInterviewExtractionController({
    interviewExtractionService: extractionService
  });

  router.use(authenticate, requireRole("ADMIN", "HR"));
  router.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    return next();
  });
  router.post(
    "/:assessmentId/audio",
    validateRequestPart("params", assessmentParamsSchema),
    createAssessmentAudioUpload({ maxFileSizeBytes }),
    controller.upload
  );
  router.get(
    "/:assessmentId/audio",
    validateRequestPart("params", assessmentParamsSchema),
    controller.list
  );
  router.get(
    "/:assessmentId/audio/:audioId/download",
    validateRequestPart("params", assessmentAudioParamsSchema),
    controller.download
  );
  router.post(
    "/:assessmentId/audio/:audioId/transcribe",
    validateRequestPart("params", assessmentAudioParamsSchema),
    controller.transcribe
  );
  router.get(
    "/:assessmentId/audio/:audioId/transcription",
    validateRequestPart("params", assessmentAudioParamsSchema),
    controller.getTranscription
  );
  router.post(
    "/:assessmentId/audio/:audioId/extraction",
    validateRequestPart("params", interviewExtractionParamsSchema),
    extractionController.start
  );
  router.get(
    "/:assessmentId/audio/:audioId/extraction",
    validateRequestPart("params", interviewExtractionParamsSchema),
    extractionController.get
  );
  router.patch(
    "/:assessmentId/audio/:audioId/extraction",
    validateRequestPart("params", interviewExtractionParamsSchema),
    validateBody(reviewInterviewExtractionRequestSchema),
    extractionController.review
  );
  router.post(
    "/:assessmentId/audio/:audioId/extraction/confirm",
    validateRequestPart("params", interviewExtractionParamsSchema),
    extractionController.confirm
  );

  return router;
}

module.exports = createAssessmentAudioRoutes;
