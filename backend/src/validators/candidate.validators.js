const { z } = require("zod");

const candidateStatuses = [
  "NEW",
  "RESUME_REVIEWED",
  "HR_SCREENING",
  "SHORTLISTED",
  "TECHNICAL_ROUND",
  "ON_HOLD",
  "REJECTED",
  "HIRED"
];

const optionalEmail = z
  .union([
    z.string().trim().email().transform((email) => email.toLowerCase()),
    z.literal(""),
    z.null()
  ])
  .optional()
  .transform((email) => email === "" ? null : email);

const optionalPhone = z
  .union([
    z.string().trim().max(32),
    z.literal(""),
    z.null()
  ])
  .optional()
  .transform((phone) => phone === "" ? null : phone);

const candidateProfileFields = {
  fullName: z.string().trim().min(2).max(150),
  email: optionalEmail,
  phone: optionalPhone
};

const createCandidateSchema = z
  .object({
    ...candidateProfileFields,
    currentStatus: z.enum(candidateStatuses).optional()
  })
  .strict();

const updateCandidateSchema = z
  .object(candidateProfileFields)
  .partial()
  .strict()
  .refine((candidate) => Object.keys(candidate).length > 0, {
    message: "At least one candidate field must be provided"
  });

const updateCandidateStatusSchema = z
  .object({
    currentStatus: z.enum(candidateStatuses)
  })
  .strict();

const positiveIntegerQuery = (defaultValue, maximum) => z.preprocess(
  (value) => value === undefined ? String(defaultValue) : value,
  z.string()
    .regex(/^\d+$/, "Must be a positive integer")
    .transform(Number)
    .pipe(z.number().int().min(1).max(maximum))
);

const searchQuery = z.preprocess(
  (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().min(1).max(100).optional()
);

const listCandidatesQuerySchema = z
  .object({
    page: positiveIntegerQuery(1, Number.MAX_SAFE_INTEGER),
    limit: positiveIntegerQuery(20, 100),
    search: searchQuery,
    status: z.enum(candidateStatuses).optional(),
    includeArchived: z
      .enum(["true", "false"])
      .optional()
      .transform((value) => value === "true")
  })
  .strict();

const candidateIdParamsSchema = z
  .object({
    id: z.string().trim().min(1).max(64)
  })
  .strict();

module.exports = {
  candidateStatuses,
  candidateIdParamsSchema,
  createCandidateSchema,
  listCandidatesQuerySchema,
  updateCandidateSchema,
  updateCandidateStatusSchema
};
