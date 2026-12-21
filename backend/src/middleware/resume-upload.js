const path = require("node:path");
const multer = require("multer");
const createResumeError = require("../utils/resume-error");

const MAX_RESUME_SIZE = 5 * 1024 * 1024;
const FILE_TYPES = {
  ".pdf": {
    fileType: "PDF",
    mimeType: "application/pdf"
  },
  ".docx": {
    fileType: "DOCX",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  }
};

function getResumeFileType(filename, mimeType) {
  const normalizedFilename = filename.split(/[\\/]/).pop() || "";
  const extension = path.extname(normalizedFilename).toLowerCase();
  const fileType = FILE_TYPES[extension];

  if (!fileType || mimeType.toLowerCase() !== fileType.mimeType) {
    throw createResumeError(
      415,
      "RESUME_UNSUPPORTED_TYPE",
      "Only PDF and DOCX resumes are supported"
    );
  }

  return fileType.fileType;
}

function createResumeUpload() {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_RESUME_SIZE,
      files: 1,
      fields: 0,
      fieldNameSize: 64
    },
    fileFilter(req, file, callback) {
      try {
        file.resumeFileType = getResumeFileType(file.originalname, file.mimetype);
        return callback(null, true);
      } catch (error) {
        return callback(error);
      }
    }
  }).single("resume");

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
            ? "Resume must be 5 MB or smaller"
            : "Invalid resume upload"
        });
      }

      if (error.statusCode) {
        return res.status(error.statusCode).json({
          success: false,
          message: error.publicMessage
        });
      }

      return next(error);
    });
  };
}

module.exports = { createResumeUpload, getResumeFileType, MAX_RESUME_SIZE };
