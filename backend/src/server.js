const createApp = require("./app");
const createGeminiResumeProfileParser =
  require("./services/parsing/gemini-resume-profile-parser");
const createGeminiInterviewQuestionGenerator =
  require("./services/parsing/gemini-interview-question-generator");
const createAssemblyAIAudioTranscriber =
  require("./services/parsing/assemblyai-audio-transcriber");
const createGeminiInterviewExtractor =
  require("./services/parsing/gemini-interview-extractor");
const { getGeminiModels } = require("./config/gemini");
const {
  getSyncInterval,
  startDriveFolderSyncScheduler
} = require("./services/drive-folder-sync-scheduler");

function createProductionServices({
  assemblyAiApiKey = process.env.ASSEMBLYAI_API_KEY
} = {}) {
  const { textModel } = getGeminiModels();
  return {
    resumeProfileParser: createGeminiResumeProfileParser({ model: textModel }),
    interviewQuestionGenerator: createGeminiInterviewQuestionGenerator({
      model: textModel
    }),
    audioTranscriber: createAssemblyAIAudioTranscriber({
      apiKey: assemblyAiApiKey
    }),
    interviewExtractor: createGeminiInterviewExtractor({ model: textModel })
  };
}

function createProductionApp(options) {
  return createApp(createProductionServices(options));
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const app = createProductionApp();
  startDriveFolderSyncScheduler({
    syncService: app.locals.driveFolderSyncService,
    intervalMs: getSyncInterval()
  });
  app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
}

module.exports = { createProductionApp, createProductionServices };
