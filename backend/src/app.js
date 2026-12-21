require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");
const healthRoutes = require("./routes/health.routes");
const dbHealthRoutes = require("./routes/db-health.routes");
const authRoutes = require("./routes/auth.routes");
const candidateRoutes = require("./routes/candidate.routes");
const assessmentRoutes = require("./routes/assessment.routes");
const assessmentAudioRoutes = require("./routes/assessment-audio.routes");
const interviewQuestionRoutes = require("./routes/interview-question.routes");
const resumeRoutes = require("./routes/resume.routes");
const driveResumePreviewRoutes = require("./routes/drive-resume-preview.routes");
const prisma = require("./lib/prisma");
const { getJwtConfig } = require("./config/auth");
const driveFolderRoutes = require("./routes/drive-folder.routes");
const createDriveFolderClient =
  require("./services/google-drive-folder-client").createGoogleDriveFolderClient;
const createDriveFolderSyncService =
  require("./services/drive-folder-sync.service");
const createCandidateService = require("./services/candidate.service");
const createResumeService = require("./services/resume.service");
const createLocalResumeStorage =
  require("./services/storage/local-resume-storage");

function createApp({
  prismaClient = prisma,
  jwtConfigProvider = getJwtConfig,
  resumeStorage,
  driveFolderClient,
  driveFolderSyncService: injectedDriveFolderSyncService,
  resumeTextExtractor,
  resumeProfileParser = null,
  resumeProfileProcessingTimeoutMs,
  driveResumeImporter,
  interviewQuestionGenerator = null,
  interviewQuestionGenerationTimeoutMs,
  assessmentAudioStorage,
  audioMaxFileSizeBytes,
  audioTranscriber = null,
  audioTranscriptionTimeoutMs,
  interviewExtractor = null,
  interviewExtractionTimeoutMs
} = {}) {
  const app = express();
  const fileStorage = resumeStorage || createLocalResumeStorage();
  const actualDriveFolderClient = driveFolderClient || createDriveFolderClient();
  const actualDriveFolderSyncService = injectedDriveFolderSyncService
    || createDriveFolderSyncService({
      prismaClient,
      driveFolderClient: actualDriveFolderClient,
      candidateService: createCandidateService({ prismaClient }),
      resumeService: createResumeService({
        prismaClient,
        fileStorage,
        textExtractor: resumeTextExtractor
      })
    });

  app.locals.driveFolderSyncService = actualDriveFolderSyncService;

  app.use(helmet());
  app.use(cors());
  app.use(morgan("dev"));
  app.use(express.json());

  app.use("/api/health", healthRoutes);
  app.use("/api/db-health", dbHealthRoutes);
  app.use("/api/auth", authRoutes({ prismaClient, jwtConfigProvider }));
  app.use("/api/candidates", candidateRoutes({ prismaClient, jwtConfigProvider }));
  app.use(
    "/api/drive-folders",
    driveFolderRoutes({
      prismaClient,
      jwtConfigProvider,
      driveFolderSyncService: actualDriveFolderSyncService
    })
  );
  app.use(
    "/api/resumes",
    driveResumePreviewRoutes({
      prismaClient,
      jwtConfigProvider,
      driveResumeImporter,
      resumeTextExtractor
    })
  );
  app.use(
    "/api/candidates/:candidateId/resumes",
    resumeRoutes({
      prismaClient,
      jwtConfigProvider,
      fileStorage,
      textExtractor: resumeTextExtractor,
      profileParser: resumeProfileParser,
      profileProcessingTimeoutMs: resumeProfileProcessingTimeoutMs,
      driveResumeImporter
    })
  );
  app.use(
    "/api/candidates/:candidateId",
    interviewQuestionRoutes({
      prismaClient,
      jwtConfigProvider,
      questionGenerator: interviewQuestionGenerator,
      generationTimeoutMs: interviewQuestionGenerationTimeoutMs === undefined
        ? resumeProfileProcessingTimeoutMs
        : interviewQuestionGenerationTimeoutMs
    })
  );
  app.use(
    "/api/candidates/:candidateId/assessments",
    assessmentRoutes({ prismaClient, jwtConfigProvider })
  );
  app.use(
    "/api/candidates/:candidateId/assessments",
    assessmentAudioRoutes({
      prismaClient,
      jwtConfigProvider,
      audioStorage: assessmentAudioStorage,
      maxFileSizeBytes: audioMaxFileSizeBytes,
      audioTranscriber,
      transcriptionTimeoutMs: audioTranscriptionTimeoutMs,
      interviewExtractor,
      interviewExtractionTimeoutMs
    })
  );

  app.use((error, req, res, next) => {
    console.error("Request failed:", error.code || error.name || "UNKNOWN_ERROR");
    return res.status(500).json({
      success: false,
      message: "An unexpected error occurred"
    });
  });

  return app;
}

module.exports = createApp;
