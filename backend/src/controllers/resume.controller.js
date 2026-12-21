const MIME_TYPES = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
};

const RESUME_METADATA_FIELDS = [
  "id",
  "candidateId",
  "version",
  "originalFilename",
  "fileType",
  "fileSize",
  "uploadedAt",
  "extractionStatus"
];

function resumeMetadata(resume) {
  return Object.fromEntries(
    RESUME_METADATA_FIELDS.map((field) => [field, resume[field]])
  );
}

function createResumeController({ resumeService, driveResumeImporter }) {
  function handleError(error, res, next) {
    if (error.statusCode && error.publicMessage) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.publicMessage
      });
    }

    if (error.code === "ENOENT") {
      return res.status(404).json({
        success: false,
        message: "Resume file not found"
      });
    }

    return next(error);
  }

  function sendNotFound(res) {
    return res.status(404).json({
      success: false,
      message: "Candidate or resume not found"
    });
  }

  return {
    upload: async (req, res, next) => {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Resume file is required"
        });
      }

      try {
        const resume = await resumeService.uploadResume({
          candidateId: req.validatedRequest.params.candidateId,
          file: req.file,
          actor: req.user
        });

        if (!resume) {
          return res.status(404).json({
            success: false,
            message: "Active candidate not found"
          });
        }

        return res.status(201).json({
          success: true,
          data: { resume: resumeMetadata(resume) }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    importFromDrive: async (req, res, next) => {
      try {
        const file = await driveResumeImporter(
          req.body.driveUrl
        );
        const resume = await resumeService.uploadResume({
          candidateId: req.validatedRequest.params.candidateId,
          file,
          actor: req.user
        });

        if (!resume) {
          return res.status(404).json({
            success: false,
            message: "Active candidate not found"
          });
        }

        return res.status(201).json({
          success: true,
          data: { resume: resumeMetadata(resume) }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    list: async (req, res, next) => {
      try {
        const resumes = await resumeService.listResumes(
          req.validatedRequest.params.candidateId
        );

        if (!resumes) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { resumes: resumes.map(resumeMetadata) }
        });
      } catch (error) {
        return next(error);
      }
    },

    getById: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const resume = await resumeService.getResume(candidateId, resumeId);

        if (!resume) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: {
            resume: {
              ...resumeMetadata(resume),
              extractedText: resume.extractedText
            }
          }
        });
      } catch (error) {
        return next(error);
      }
    },

    download: async (req, res, next) => {
      try {
        const { candidateId, resumeId } = req.validatedRequest.params;
        const result = await resumeService.getResumeForDownload(candidateId, resumeId);

        if (!result) {
          return sendNotFound(res);
        }

        res.type(MIME_TYPES[result.resume.fileType]);
        res.attachment(result.resume.originalFilename);
        return res.status(200).send(result.content);
      } catch (error) {
        return handleError(error, res, next);
      }
    }
  };
}

module.exports = createResumeController;
