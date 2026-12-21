const { z } = require("zod");

const assessmentParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    assessmentId: z.string().trim().min(1).max(64)
  })
  .strict();

const assessmentAudioParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    assessmentId: z.string().trim().min(1).max(64),
    audioId: z.string().trim().min(1).max(64)
  })
  .strict();

module.exports = {
  assessmentAudioParamsSchema,
  assessmentParamsSchema
};
