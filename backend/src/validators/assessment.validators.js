const { z } = require("zod");

const candidateParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64)
  })
  .strict();

const assessmentParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    assessmentId: z.string().trim().min(1).max(64)
  })
  .strict();

const assessmentQuestionParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    assessmentId: z.string().trim().min(1).max(64),
    assessmentQuestionId: z.string().trim().min(1).max(64)
  })
  .strict();

const createAssessmentRequestSchema = z
  .object({
    questionSetId: z.string().trim().min(1).max(64)
  })
  .strict();

const assessmentQuestionStatusRequestSchema = z
  .object({
    status: z.enum(["ASKED", "SKIPPED", "NOT_APPLICABLE"])
  })
  .strict();

module.exports = {
  assessmentParamsSchema,
  assessmentQuestionParamsSchema,
  assessmentQuestionStatusRequestSchema,
  candidateParamsSchema,
  createAssessmentRequestSchema
};
