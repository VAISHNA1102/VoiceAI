const path = require("node:path");
const multer = require("multer");

const DEFAULT_MAX_AUDIO_SIZE_BYTES = 125 * 1024 * 1024;
const AUDIO_FILE_TYPES = {
  ".mp3": {
    extension: "mp3",
    mimeTypes: ["audio/mpeg", "audio/mp3"]
  },
  ".wav": {
    extension: "wav",
    mimeTypes: ["audio/wav", "audio/x-wav", "audio/wave"]
  },
  ".m4a": {
    extension: "m4a",
    mimeTypes: ["audio/mp4", "audio/x-m4a"]
  },
  ".webm": {
    extension: "webm",
    mimeTypes: ["audio/webm"]
  }
};

function createUploadError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function getMaxAudioSize(configuredMaxFileSizeBytes) {
  const configured = configuredMaxFileSizeBytes === undefined
    ? process.env.AUDIO_NOTE_MAX_SIZE_BYTES
    : configuredMaxFileSizeBytes;
  const maxFileSizeBytes = configured === undefined
    ? DEFAULT_MAX_AUDIO_SIZE_BYTES
    : Number(configured);

  if (!Number.isSafeInteger(maxFileSizeBytes) || maxFileSizeBytes < 1) {
    throw new Error("AUDIO_NOTE_MAX_SIZE_BYTES must be a positive integer");
  }

  return maxFileSizeBytes;
}

function getAudioExtension(originalname, mimetype) {
  const filename = typeof originalname === "string"
    ? originalname.split(/[\\/]/).pop()
    : "";
  const extension = path.extname(filename || "").toLowerCase();
  const fileType = AUDIO_FILE_TYPES[extension];
  const normalizedMimeType = typeof mimetype === "string"
    ? mimetype.toLowerCase().split(";")[0].trim()
    : "";

  if (!fileType || !fileType.mimeTypes.includes(normalizedMimeType)) {
    throw createUploadError(
      415,
      "AUDIO_UNSUPPORTED_TYPE",
      "Supported audio formats are MP3, WAV, M4A, and WebM"
    );
  }

  return fileType.extension;
}

function createAssessmentAudioUpload({ maxFileSizeBytes } = {}) {
  const maxFileSize = getMaxAudioSize(maxFileSizeBytes);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxFileSize,
      files: 1,
      fields: 0,
      fieldNameSize: 64
    },
    fileFilter(req, file, callback) {
      try {
        file.audioExtension = getAudioExtension(file.originalname, file.mimetype);
        return callback(null, true);
      } catch (error) {
        return callback(error);
      }
    }
  }).single("audio");

  return (req, res, next) => {
    upload(req, res, (error) => {
      if (!error) {
        return next();
      }

      if (error instanceof multer.MulterError) {
        const isTooLarge = error.code === "LIMIT_FILE_SIZE";
        return res.status(isTooLarge ? 413 : 400).json({
          success: false,
          message: isTooLarge
            ? "Audio note exceeds the configured upload size limit"
            : "Invalid audio upload"
        });
      }

      if (error.statusCode && error.publicMessage) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.publicMessage
        });
      }

      return next(error);
    });
  };
}

module.exports = {
  createAssessmentAudioUpload,
  DEFAULT_MAX_AUDIO_SIZE_BYTES,
  getAudioExtension,
  getMaxAudioSize
};
