const { randomUUID } = require("node:crypto");
const { recordCandidateActivity } =
  require("./candidate-activity.service");

const AUDIO_NOTE_SELECT = {
  id: true,
  assessmentId: true,
  originalFilename: true,
  mimeType: true,
  fileSize: true,
  uploadedById: true,
  uploadedAt: true
};
const AUDIO_TRANSCRIPTION_SELECT = {
  id: true,
  assessmentId: true,
  mimeType: true,
  storageKey: true,
  transcriptionStatus: true,
  transcript: true,
  transcriptionProvider: true,
  transcriptionModel: true,
  transcriptionStartedAt: true,
  transcribedAt: true,
  transcriptionErrorCode: true,
  transcriptionRunId: true
};
const DEFAULT_TRANSCRIPTION_TIMEOUT_MS = 900000;
const SUPPORTED_TRANSCRIPTION_PROVIDERS = new Set([
  "google-gemini",
  "assemblyai"
]);

function getTranscriptionTimeoutMs(configuredTimeoutMs) {
  const rawTimeout = configuredTimeoutMs === undefined
    ? process.env.AUDIO_TRANSCRIPTION_TIMEOUT_MS
    : configuredTimeoutMs;
  const timeoutMs = rawTimeout === undefined
    ? DEFAULT_TRANSCRIPTION_TIMEOUT_MS
    : Number(rawTimeout);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error("AUDIO_TRANSCRIPTION_TIMEOUT_MS must be a positive integer");
  }

  return timeoutMs;
}

function createAudioError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function getTranscriptionError(error) {
  if (error && error.code === "ENOENT") {
    return createAudioError(404, "AUDIO_NOTE_FILE_NOT_FOUND", "Audio note file not found");
  }

  const code = error && error.code;
  if (code === "TRANSCRIPTION_TIMEOUT") {
    return createAudioError(504, code, "Audio transcription timed out");
  }
  if (code === "TRANSCRIPTION_RATE_LIMITED") {
    return createAudioError(429, code, "Audio transcription is temporarily rate limited");
  }
  if (code === "TRANSCRIPTION_UNAVAILABLE") {
    return createAudioError(503, code, "Audio transcription is unavailable");
  }
  if (code === "TRANSCRIPTION_INVALID_OUTPUT") {
    return createAudioError(502, code, "The transcription provider returned invalid data");
  }

  return createAudioError(502, "TRANSCRIPTION_FAILED", "Audio transcription failed");
}

function toTranscription(audioNote) {
  return {
    audioId: audioNote.id,
    status: audioNote.transcriptionStatus,
    transcript: audioNote.transcript,
    provider: audioNote.transcriptionProvider,
    model: audioNote.transcriptionModel,
    startedAt: audioNote.transcriptionStartedAt,
    completedAt: audioNote.transcribedAt,
    errorCode: audioNote.transcriptionErrorCode
  };
}

function getOriginalFilename(originalname) {
  const filename = typeof originalname === "string"
    ? originalname.split(/[\\/]/).pop().trim()
    : "";

  if (!filename
      || filename.length > 255
      || /[\u0000-\u001f\u007f]/.test(filename)) {
    throw createAudioError(
      400,
      "AUDIO_INVALID_FILENAME",
      "The uploaded audio filename is invalid"
    );
  }

  return filename;
}

function createAssessmentAudioService({
  prismaClient,
  fileStorage,
  transcriber = null,
  transcriptionTimeoutMs
}) {
  const timeoutMs = getTranscriptionTimeoutMs(transcriptionTimeoutMs);
  const activeTranscriptionRuns = new Map();

  async function removeStoredFile(storageKey) {
    try {
      await fileStorage.remove(storageKey);
    } catch (error) {
      console.error("Audio storage cleanup failed:", error.code || error.name);
    }
  }

  async function findAssessment(candidateId, assessmentId) {
    return prismaClient.assessment.findFirst({
      where: { id: assessmentId, candidateId },
      select: { id: true }
    });
  }

  async function findOwnedAudioNote(candidateId, assessmentId, audioId) {
    const assessment = await findAssessment(candidateId, assessmentId);
    if (!assessment) {
      return null;
    }

    return prismaClient.audioNote.findFirst({
      where: { id: audioId, assessmentId },
      select: AUDIO_TRANSCRIPTION_SELECT
    });
  }

  async function findCurrentTranscription(audioId, assessmentId) {
    return prismaClient.audioNote.findFirst({
      where: { id: audioId, assessmentId },
      select: AUDIO_TRANSCRIPTION_SELECT
    });
  }

  async function failTranscription(audioId, runId, code) {
    await prismaClient.audioNote.updateMany({
      where: {
        id: audioId,
        transcriptionStatus: "PROCESSING",
        transcriptionRunId: runId
      },
      data: {
        transcriptionStatus: "FAILED",
        transcriptionErrorCode: code,
        transcriptionRunId: null
      }
    });
  }

  return {
    async uploadAudioNote({
      candidateId,
      assessmentId,
      userId,
      actor,
      file
    }) {
      const assessment = await findAssessment(candidateId, assessmentId);
      if (!assessment) {
        return null;
      }

      const originalFilename = getOriginalFilename(file.originalname);
      const storageKey = await fileStorage.save(file.buffer, file.audioExtension);

      try {
        return await prismaClient.$transaction(async (transaction) => {
          const audioNote = await transaction.audioNote.create({
            data: {
              assessmentId,
              originalFilename,
              storageKey,
              mimeType: file.mimetype.toLowerCase().split(";")[0].trim(),
              fileSize: file.buffer.length,
              uploadedById: userId
            },
            select: AUDIO_NOTE_SELECT
          });

          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "AUDIO_UPLOADED",
            description: "Interview audio uploaded",
            actor,
            metadata: {
              assessmentId,
              audioNoteId: audioNote.id
            }
          });

          return audioNote;
        });
      } catch (error) {
        await removeStoredFile(storageKey);
        throw error;
      }
    },

    async listAudioNotes({ candidateId, assessmentId }) {
      const assessment = await findAssessment(candidateId, assessmentId);
      if (!assessment) {
        return null;
      }

      return prismaClient.audioNote.findMany({
        where: { assessmentId },
        select: AUDIO_NOTE_SELECT,
        orderBy: { uploadedAt: "desc" }
      });
    },

    async getAudioNoteForDownload({ candidateId, assessmentId, audioId }) {
      const assessment = await findAssessment(candidateId, assessmentId);
      if (!assessment) {
        return null;
      }

      const audioNote = await prismaClient.audioNote.findFirst({
        where: { id: audioId, assessmentId },
        select: {
          ...AUDIO_NOTE_SELECT,
          storageKey: true
        }
      });
      if (!audioNote) {
        return null;
      }

      const content = await fileStorage.read(audioNote.storageKey);
      const { storageKey, ...metadata } = audioNote;
      return { audioNote: metadata, content };
    },

    async getAudioTranscription({ candidateId, assessmentId, audioId }) {
      const audioNote = await findOwnedAudioNote(
        candidateId,
        assessmentId,
        audioId
      );
      return audioNote ? toTranscription(audioNote) : null;
    },

    async transcribeAudioNote({ candidateId, assessmentId, audioId }) {
      const audioNote = await findOwnedAudioNote(
        candidateId,
        assessmentId,
        audioId
      );
      if (!audioNote) {
        return null;
      }

      if (audioNote.transcriptionStatus === "COMPLETED") {
        return { transcription: toTranscription(audioNote) };
      }
      if (activeTranscriptionRuns.has(audioId)
          || audioNote.transcriptionStatus === "PROCESSING") {
        throw createAudioError(
          409,
          "TRANSCRIPTION_IN_PROGRESS",
          "Audio transcription is already in progress"
        );
      }
      if (!transcriber || typeof transcriber.transcribe !== "function") {
        throw createAudioError(
          503,
          "TRANSCRIPTION_UNAVAILABLE",
          "AssemblyAI audio transcription is not configured"
        );
      }

      const runId = randomUUID();
      const startedAt = new Date();
      const claim = await prismaClient.audioNote.updateMany({
        where: {
          id: audioId,
          assessmentId,
          transcriptionStatus: { in: ["PENDING", "FAILED"] }
        },
        data: {
          transcriptionStatus: "PROCESSING",
          transcriptionStartedAt: startedAt,
          transcriptionErrorCode: null,
          transcriptionRunId: runId
        }
      });

      if (claim.count !== 1) {
        const current = await findCurrentTranscription(audioId, assessmentId);
        if (!current) {
          return null;
        }
        if (current.transcriptionStatus === "COMPLETED") {
          return { transcription: toTranscription(current) };
        }
        throw createAudioError(
          409,
          "TRANSCRIPTION_IN_PROGRESS",
          "Audio transcription is already in progress"
        );
      }

      activeTranscriptionRuns.set(audioId, runId);
      const abortController = new AbortController();
      let timeoutId;
      let timeoutError = null;
      const transcriptionPromise = Promise.resolve().then(async () => {
        const audio = await fileStorage.read(audioNote.storageKey);
        return transcriber.transcribe({
          audio,
          mimeType: audioNote.mimeType,
          signal: abortController.signal
        });
      });
      const releaseActiveRun = () => {
        if (activeTranscriptionRuns.get(audioId) === runId) {
          activeTranscriptionRuns.delete(audioId);
        }
      };
      transcriptionPromise.then(releaseActiveRun, releaseActiveRun);

      let generated;
      try {
        generated = await Promise.race([
          transcriptionPromise,
          new Promise((resolve, reject) => {
            timeoutId = setTimeout(() => {
              timeoutError = createAudioError(
                504,
                "TRANSCRIPTION_TIMEOUT",
                "Audio transcription timed out"
              );
              abortController.abort();
              reject(timeoutError);
            }, timeoutMs);
          })
        ]);
      } catch (error) {
        abortController.abort();
        const publicError = timeoutError || getTranscriptionError(error);
        const errorCode = publicError.code || "TRANSCRIPTION_FAILED";
        await failTranscription(audioId, runId, errorCode);
        throw publicError;
      } finally {
        clearTimeout(timeoutId);
      }

      const transcript = generated && typeof generated.transcript === "string"
        ? generated.transcript.trim()
        : "";
      const provider = generated && generated.metadata
        && generated.metadata.provider;
      const model = generated && generated.metadata
        && generated.metadata.model;

      if (!transcript
          || !SUPPORTED_TRANSCRIPTION_PROVIDERS.has(provider)
          || typeof model !== "string"
          || !model.trim()) {
        const invalidOutput = createAudioError(
          502,
          "TRANSCRIPTION_INVALID_OUTPUT",
          "The transcription provider returned invalid data"
        );
        await failTranscription(audioId, runId, invalidOutput.code);
        throw invalidOutput;
      }

      const completedAt = new Date();
      let completion;
      try {
        completion = await prismaClient.$transaction(async (transaction) => {
          const result = await transaction.audioNote.updateMany({
            where: {
              id: audioId,
              assessmentId,
              transcriptionStatus: "PROCESSING",
              transcriptionRunId: runId
            },
            data: {
              transcriptionStatus: "COMPLETED",
              transcript,
              transcriptionProvider: provider,
              transcriptionModel: model.trim(),
              transcribedAt: completedAt,
              transcriptionErrorCode: null,
              transcriptionRunId: null
            }
          });

          if (result.count === 1) {
            await recordCandidateActivity(transaction, {
              candidateId,
              eventType: "TRANSCRIPTION_COMPLETED",
              description: "Interview audio transcription completed",
              metadata: {
                assessmentId,
                audioNoteId: audioId,
                provider
              }
            });
          }

          return result;
        });
      } catch (error) {
        await failTranscription(audioId, runId, "TRANSCRIPTION_FAILED");
        throw error;
      }

      if (completion.count !== 1) {
        const current = await findCurrentTranscription(audioId, assessmentId);
        if (current && current.transcriptionStatus === "COMPLETED") {
          return { transcription: toTranscription(current) };
        }
        throw createAudioError(
          409,
          "TRANSCRIPTION_STATE_CHANGED",
          "Audio transcription state changed; retrieve its current status"
        );
      }

      return {
        transcription: toTranscription({
          ...audioNote,
          transcriptionStatus: "COMPLETED",
          transcript,
          transcriptionProvider: provider,
          transcriptionModel: model.trim(),
          transcriptionStartedAt: startedAt,
          transcribedAt: completedAt,
          transcriptionErrorCode: null
        })
      };
    }
  };
}

module.exports = createAssessmentAudioService;
