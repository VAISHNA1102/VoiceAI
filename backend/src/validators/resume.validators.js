const { z } = require("zod");

const importDriveResumeSchema = z
  .object({
    driveUrl: z.string().trim().url().max(2048)
  })
  .strict();

const candidateResumeParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64)
  })
  .strict();

const resumeParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    resumeId: z.string().trim().min(1).max(64)
  })
  .strict();

module.exports = {
  candidateResumeParamsSchema,
  importDriveResumeSchema,
  resumeParamsSchema
};
