function sendNotFound(res, message = "Assessment or audio note not found") {
  return res.status(404).json({
    success: false,
    message
  });
}

function handleError(error, res, next) {
  if (error.statusCode && error.publicMessage) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.publicMessage
    });
  }

  if (error.code === "ENOENT") {
    return sendNotFound(res, "Audio note file not found");
  }

  return next(error);
}

function createAssessmentAudioController({ assessmentAudioService }) {
  return {
    upload: async (req, res, next) => {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Audio file is required"
        });
      }

      try {
        const audioNote = await assessmentAudioService.uploadAudioNote({
          ...req.validatedRequest.params,
          userId: req.user.id,
          actor: req.user,
          file: req.file
        });
        if (!audioNote) {
          return sendNotFound(res);
        }

        return res.status(201).json({
          success: true,
          data: { audioNote }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    list: async (req, res, next) => {
      try {
        const audioNotes = await assessmentAudioService.listAudioNotes(
          req.validatedRequest.params
        );
        if (!audioNotes) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { audioNotes }
        });
      } catch (error) {
        return next(error);
      }
    },

    download: async (req, res, next) => {
      try {
        const result = await assessmentAudioService.getAudioNoteForDownload(
          req.validatedRequest.params
        );
        if (!result) {
          return sendNotFound(res);
        }

        res.type(result.audioNote.mimeType);
        res.attachment(result.audioNote.originalFilename);
        res.set("X-Content-Type-Options", "nosniff");
        return res.status(200).send(result.content);
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    transcribe: async (req, res, next) => {
      try {
        const result = await assessmentAudioService.transcribeAudioNote(
          req.validatedRequest.params
        );
        if (!result) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { transcription: result.transcription }
        });
      } catch (error) {
        return handleError(error, res, next);
      }
    },

    getTranscription: async (req, res, next) => {
      try {
        const transcription = await assessmentAudioService.getAudioTranscription(
          req.validatedRequest.params
        );
        if (!transcription) {
          return sendNotFound(res);
        }

        return res.status(200).json({
          success: true,
          data: { transcription }
        });
      } catch (error) {
        return next(error);
      }
    }
  };
}

module.exports = createAssessmentAudioController;
