const { z } = require("zod");

const nullableText = (maximum) => z
  .string()
  .trim()
  .min(1)
  .max(maximum)
  .nullable();

const candidateDetailsSchema = z
  .object({
    fullName: nullableText(200),
    email: z.string().trim().email().max(254).transform((value) =>
      value.toLowerCase()
    ).nullable(),
    phone: z.string().trim().min(3).max(40).nullable()
  })
  .strict();

function answerSchema(evidenceSchema) {
  return z
    .object({
      assessmentQuestionId: z.string().trim().min(1).max(64).nullable(),
      matchStatus: z.enum(["MATCHED", "UNCERTAIN", "UNMATCHED"]),
      questionText: nullableText(2000),
      answerText: z.string().trim().min(1).max(6000),
      evidence: evidenceSchema
    })
    .strict()
    .superRefine((answer, context) => {
      if (answer.matchStatus === "MATCHED"
          && (!answer.assessmentQuestionId || !answer.questionText)) {
        context.addIssue({
          code: "custom",
          path: ["assessmentQuestionId"],
          message: "Matched answers require an assessment question and its text"
        });
      }
      if (answer.matchStatus !== "MATCHED" && answer.assessmentQuestionId !== null) {
        context.addIssue({
          code: "custom",
          path: ["assessmentQuestionId"],
          message: "Uncertain or unmatched answers cannot reference a question"
        });
      }
    });
}

const generatedAnswerSchema = answerSchema(
  z.string().trim().min(1).max(6000)
);
const reviewedAnswerSchema = answerSchema(
  z.string().trim().min(1).max(6000).nullable()
);

const hrFeedbackSchema = z
  .object({
    text: z.string().trim().min(1).max(5000),
    evidence: z.string().trim().min(1).max(6000)
  })
  .strict();

const reviewedHrFeedbackSchema = z
  .object({
    text: z.string().trim().min(1).max(5000),
    evidence: z.string().trim().min(1).max(6000).nullable()
  })
  .strict();

const overallRatingSchema = z
  .object({
    score: z.number().int().min(1).max(10),
    reason: nullableText(2000),
    evidence: z.string().trim().min(1).max(6000)
  })
  .strict();

const reviewedOverallRatingSchema = z
  .object({
    score: z.number().int().min(1).max(10),
    reason: nullableText(2000),
    evidence: z.string().trim().min(1).max(6000).nullable()
  })
  .strict();

const interviewExtractionOutputSchema = z
  .object({
    candidateDetails: candidateDetailsSchema,
    answers: z.array(generatedAnswerSchema).max(100),
    hrFeedback: hrFeedbackSchema.nullable(),
    overallRating: overallRatingSchema.nullable()
  })
  .strict()
  .superRefine(({ answers }, context) => {
    const matchedQuestionIds = new Set();
    answers.forEach((answer, index) => {
      if (answer.matchStatus !== "MATCHED") {
        return;
      }
      if (matchedQuestionIds.has(answer.assessmentQuestionId)) {
        context.addIssue({
          code: "custom",
          path: ["answers", index, "assessmentQuestionId"],
          message: "A prepared question may only be matched once"
        });
      }
      matchedQuestionIds.add(answer.assessmentQuestionId);
    });
  });

const reviewedInterviewExtractionSchema = z
  .object({
    candidateDetails: candidateDetailsSchema,
    answers: z.array(reviewedAnswerSchema).max(100),
    hrFeedback: reviewedHrFeedbackSchema.nullable(),
    overallRating: reviewedOverallRatingSchema.nullable()
  })
  .strict()
  .superRefine(({ answers }, context) => {
    const matchedQuestionIds = new Set();
    answers.forEach((answer, index) => {
      if (answer.matchStatus !== "MATCHED") {
        return;
      }
      if (matchedQuestionIds.has(answer.assessmentQuestionId)) {
        context.addIssue({
          code: "custom",
          path: ["answers", index, "assessmentQuestionId"],
          message: "A prepared question may only be matched once"
        });
      }
      matchedQuestionIds.add(answer.assessmentQuestionId);
    });
  });

const interviewExtractionParamsSchema = z
  .object({
    candidateId: z.string().trim().min(1).max(64),
    assessmentId: z.string().trim().min(1).max(64),
    audioId: z.string().trim().min(1).max(64)
  })
  .strict();

const reviewInterviewExtractionRequestSchema = z
  .object({
    candidateDetails: z
      .object({
        fullName: z.string().trim().min(1).max(200).optional(),
        email: z.string().trim().email().max(254).transform((value) =>
          value.toLowerCase()
        ).optional(),
        phone: z.string().trim().min(3).max(40).optional()
      })
      .strict()
      .optional(),
    answers: z.array(reviewedAnswerSchema).max(100).optional(),
    hrFeedback: reviewedHrFeedbackSchema.nullable().optional(),
    overallRating: reviewedOverallRatingSchema.nullable().optional()
  })
  .strict();

module.exports = {
  interviewExtractionOutputSchema,
  interviewExtractionParamsSchema,
  reviewedInterviewExtractionSchema,
  reviewInterviewExtractionRequestSchema
};
