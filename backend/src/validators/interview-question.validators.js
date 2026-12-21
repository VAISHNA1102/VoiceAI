const { z } = require("zod");

const questionCategorySchema = z.enum([
  "EXPERIENCE",
  "TECHNICAL_FUNCTIONAL_SKILLS",
  "PROJECT_DEPTH",
  "PROBLEM_SOLVING",
  "COMMUNICATION",
  "ROLE_FIT",
  "CLARIFICATION"
]);

const generatedQuestionSchema = z
  .object({
    questionText: z.string().trim().min(1).max(2000),
    keyPointsToListenFor: z
      .array(z.string().trim().min(1).max(500))
      .min(2)
      .max(5),
    category: questionCategorySchema,
    rationale: z.string().trim().min(1).max(1500),
    sourceType: z.enum(["RESUME", "ROLE"]),
    sourceEvidence: z.string().trim().min(1).max(1000)
  })
  .strict();

const questionGenerationOutputSchema = z
  .object({
    questions: z.array(generatedQuestionSchema).min(5).max(8)
  })
  .strict()
  .superRefine(({ questions }, context) => {
    const seen = new Set();
    questions.forEach((question, index) => {
      const normalized = question.questionText.toLocaleLowerCase();
      if (seen.has(normalized)) {
        context.addIssue({
          code: "custom",
          path: ["questions", index, "questionText"],
          message: "Duplicate questions are not allowed"
        });
      }
      seen.add(normalized);
    });
  });

const questionGeneratorMetadataSchema = z
  .object({
    provider: z.string().trim().min(1).max(100),
    model: z.string().trim().min(1).max(150),
    generatorVersion: z.string().trim().min(1).max(100)
  })
  .strict();

const candidateParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64)
  })
  .strict();

const generateQuestionSetParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    resumeId: z.string().trim().min(1).max(64)
  })
  .strict();

const questionSetParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    questionSetId: z.string().trim().min(1).max(64)
  })
  .strict();

const questionParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    questionSetId: z.string().trim().min(1).max(64),
    questionId: z.string().trim().min(1).max(64)
  })
  .strict();

const generateQuestionSetRequestSchema = z
  .object({
    jobTitle: z.string().trim().min(1).max(200),
    department: z.string().trim().min(1).max(200).optional(),
    jobDescription: z.string().trim().min(1).max(15000).optional(),
    roleRequirements: z.string().trim().min(1).max(10000).optional()
  })
  .strict();

const editQuestionRequestSchema = z
  .object({
    questionText: z.string().trim().min(1).max(2000).optional(),
    category: questionCategorySchema.optional(),
    rationale: z.string().trim().min(1).max(1500).optional()
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const addQuestionRequestSchema = z
  .object({
    questionText: z.string().trim().min(1).max(2000),
    category: questionCategorySchema,
    rationale: z.string().trim().min(1).max(1500),
    sourceEvidence: z.string().trim().min(1).max(1000).optional()
  })
  .strict();

const selectQuestionRequestSchema = z
  .object({
    selected: z.boolean()
  })
  .strict();

const reorderQuestionsRequestSchema = z
  .object({
    questionIds: z.array(z.string().trim().min(1).max(64)).min(1).max(100)
  })
  .strict()
  .superRefine(({ questionIds }, context) => {
    if (new Set(questionIds).size !== questionIds.length) {
      context.addIssue({
        code: "custom",
        path: ["questionIds"],
        message: "Question IDs must not contain duplicates"
      });
    }
  });

module.exports = {
  addQuestionRequestSchema,
  candidateParamsSchema,
  editQuestionRequestSchema,
  generateQuestionSetParamsSchema,
  generateQuestionSetRequestSchema,
  questionCategorySchema,
  questionGenerationOutputSchema,
  questionGeneratorMetadataSchema,
  questionParamsSchema,
  questionSetParamsSchema,
  reorderQuestionsRequestSchema,
  selectQuestionRequestSchema
};
