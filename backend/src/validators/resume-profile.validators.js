const { z } = require("zod");

const nullableText = (maximum) => z
  .string()
  .trim()
  .min(1)
  .max(maximum)
  .nullable();

const resumeProfileSchema = z
  .object({
    professionalSummary: nullableText(5000),
    currentRole: z
      .object({
        title: nullableText(200),
        company: nullableText(200)
      })
      .strict(),
    totalExperienceYears: z.number().min(0).max(80).nullable(),
    skills: z.array(z.string().trim().min(1).max(100)).max(100),
    employmentHistory: z
      .array(
        z
          .object({
            title: nullableText(200),
            company: nullableText(200),
            startDate: nullableText(80),
            endDate: nullableText(80),
            isCurrent: z.boolean().nullable(),
            summary: nullableText(3000)
          })
          .strict()
      )
      .max(100),
    education: z
      .array(
        z
          .object({
            institution: nullableText(250),
            degree: nullableText(200),
            fieldOfStudy: nullableText(200),
            startDate: nullableText(80),
            endDate: nullableText(80)
          })
          .strict()
      )
      .max(100),
    projects: z
      .array(
        z
          .object({
            name: nullableText(250),
            description: nullableText(3000),
            technologies: z.array(z.string().trim().min(1).max(100)).max(100)
          })
          .strict()
      )
      .max(100),
    achievements: z.array(z.string().trim().min(1).max(1000)).max(100),
    certifications: z
      .array(
        z
          .object({
            name: nullableText(250),
            issuer: nullableText(250),
            issueDate: nullableText(80),
            expiryDate: nullableText(80)
          })
          .strict()
      )
      .max(100)
  })
  .strict();

const resumeProfileParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    resumeId: z.string().trim().min(1).max(64)
  })
  .strict();

const parseResumeProfileRequestSchema = z.preprocess(
  (value) => value === undefined ? {} : value,
  z
    .object({
      reprocess: z.boolean().default(false)
    })
    .strict()
);

const resumeProfileParserMetadataSchema = z
  .object({
    provider: z.string().trim().min(1).max(100),
    model: z.string().trim().min(1).max(150),
    parserVersion: z.string().trim().min(1).max(100),
    schemaVersion: z.string().trim().min(1).max(100)
  })
  .strict();

const resumeProfileStoredParserMetadataSchema = z.union([
  z
    .object({
      provider: z.null(),
      model: z.null(),
      parserVersion: z.null(),
      schemaVersion: z.null()
    })
    .strict(),
  resumeProfileParserMetadataSchema
]);

const resumeProfileProcessingStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "FAILED"
]);

const resumeProfileReviewStatusSchema = z.enum([
  "NOT_STARTED",
  "IN_REVIEW",
  "CONFIRMED"
]);

const resumeProfileErrorCodeSchema = z.enum([
  "PARSER_TIMEOUT",
  "PARSER_RATE_LIMITED",
  "PARSER_UNAVAILABLE",
  "PARSER_INVALID_OUTPUT",
  "PARSER_FAILED"
]).nullable();

module.exports = {
  parseResumeProfileRequestSchema,
  resumeProfileParserMetadataSchema,
  resumeProfileStoredParserMetadataSchema,
  resumeProfileProcessingStatusSchema,
  resumeProfileReviewStatusSchema,
  resumeProfileErrorCodeSchema,
  resumeProfileParamsSchema,
  resumeProfileSchema
};
