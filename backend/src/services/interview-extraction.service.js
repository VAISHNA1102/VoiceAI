const { randomUUID } = require("node:crypto");
const { recordCandidateActivity } = require("./candidate-activity.service");
const {
  interviewExtractionOutputSchema,
  reviewedInterviewExtractionSchema,
} = require("../validators/interview-extraction.validators");

const EXTRACTION_SELECT = {
  id: true,
  candidateId: true,
  assessmentId: true,
  audioNoteId: true,
  status: true,
  proposedCandidateDetails: true,
  proposedAnswers: true,
  proposedHrFeedback: true,
  proposedHrFeedbackEvidence: true,
  proposedOverallRating: true,
  proposedRatingReason: true,
  proposedRatingEvidence: true,
  reviewedCandidateDetails: true,
  reviewedAnswers: true,
  reviewedHrFeedback: true,
  reviewedHrFeedbackEvidence: true,
  reviewedOverallRating: true,
  reviewedRatingReason: true,
  reviewedRatingEvidence: true,
  provider: true,
  model: true,
  extractionStartedAt: true,
  extractedAt: true,
  errorCode: true,
  reviewedAt: true,
  reviewedById: true,
  confirmedAt: true,
  confirmedById: true,
  createdAt: true,
  updatedAt: true,
};
const DEFAULT_EXTRACTION_TIMEOUT_MS = 120000;

function getExtractionTimeoutMs(configuredTimeoutMs) {
  const rawTimeout =
    configuredTimeoutMs === undefined
      ? process.env.INTERVIEW_EXTRACTION_TIMEOUT_MS
      : configuredTimeoutMs;
  const timeoutMs =
    rawTimeout === undefined
      ? DEFAULT_EXTRACTION_TIMEOUT_MS
      : Number(rawTimeout);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error(
      "INTERVIEW_EXTRACTION_TIMEOUT_MS must be a positive integer",
    );
  }

  return timeoutMs;
}

function createExtractionError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function normalizeText(value) {
  return value
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase();
}

function containsTranscriptEvidence(transcript, evidence) {
  return normalizeText(transcript).includes(normalizeText(evidence));
}

function explicitlyStatesRating(score, evidence) {
  const numberWords = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
  ];
  const value = `(?:${score}|${numberWords[score]})`;
  const outOfTen = new RegExp(
    `\\b${value}\\s*(?:\\/\\s*10|out\\s+of\\s+(?:10|ten))\\b`,
    "i",
  );
  const explicitRating = new RegExp(
    `\\b(?:rate(?:d|s|ing)?|rating|score|give|gave)\\b[^.!?\\n]{0,40}\\b${value}\\b`,
    "i",
  );
  return outOfTen.test(evidence) || explicitRating.test(evidence);
}

function toResponse(extraction) {
  return {
    id: extraction.id,
    candidateId: extraction.candidateId,
    assessmentId: extraction.assessmentId,
    audioId: extraction.audioNoteId,
    status: extraction.status,
    proposed:
      extraction.proposedCandidateDetails === null
        ? null
        : {
            candidateDetails: extraction.proposedCandidateDetails,
            answers: extraction.proposedAnswers,
            hrFeedback:
              extraction.proposedHrFeedback === null
                ? null
                : {
                    text: extraction.proposedHrFeedback,
                    evidence: extraction.proposedHrFeedbackEvidence,
                  },
            overallRating:
              extraction.proposedOverallRating === null
                ? null
                : {
                    score: extraction.proposedOverallRating,
                    reason: extraction.proposedRatingReason,
                    evidence: extraction.proposedRatingEvidence,
                  },
          },
    reviewed: extraction.reviewedAt
      ? {
          candidateDetails: extraction.reviewedCandidateDetails,
          answers: extraction.reviewedAnswers,
          hrFeedback:
            extraction.reviewedHrFeedback === null
              ? null
              : {
                  text: extraction.reviewedHrFeedback,
                  evidence: extraction.reviewedHrFeedbackEvidence,
                },
          overallRating:
            extraction.reviewedOverallRating === null
              ? null
              : {
                  score: extraction.reviewedOverallRating,
                  reason: extraction.reviewedRatingReason,
                  evidence: extraction.reviewedRatingEvidence,
                },
        }
      : null,
    provider: extraction.provider,
    model: extraction.model,
    startedAt: extraction.extractionStartedAt,
    completedAt: extraction.extractedAt,
    errorCode: extraction.errorCode,
    reviewedAt: extraction.reviewedAt,
    confirmedAt: extraction.confirmedAt,
    createdAt: extraction.createdAt,
    updatedAt: extraction.updatedAt,
  };
}

function createInterviewExtractionService({
  prismaClient,
  extractor = null,
  extractionTimeoutMs: configuredTimeoutMs,
}) {
  const timeoutMs = getExtractionTimeoutMs(configuredTimeoutMs);
  const activeRuns = new Map();

  async function findOwnedContext(candidateId, assessmentId, audioId) {
    const assessment = await prismaClient.assessment.findFirst({
      where: { id: assessmentId, candidateId },
      select: {
        id: true,
        candidateId: true,
        questions: {
          select: {
            id: true,
            questionText: true,
            displayOrder: true,
            status: true,
            interviewQuestionId: true,
          },
          orderBy: { displayOrder: "asc" },
        },
      },
    });
    if (!assessment) {
      return null;
    }

    const audioNote = await prismaClient.audioNote.findFirst({
      where: { id: audioId, assessmentId },
      select: {
        id: true,
        assessmentId: true,
        transcriptionStatus: true,
        transcript: true,
      },
    });
    return audioNote ? { assessment, audioNote } : null;
  }

  async function getRecord(audioNoteId) {
    return prismaClient.interviewExtraction.findUnique({
      where: { audioNoteId },
      select: EXTRACTION_SELECT,
    });
  }

  async function failExtraction(extractionId, runId, errorCode) {
    await prismaClient.interviewExtraction.updateMany({
      where: {
        id: extractionId,
        status: "PROCESSING",
        runId,
      },
      data: {
        status: "FAILED",
        errorCode,
        runId: null,
      },
    });
  }

  function toPublicProviderError(error) {
    const code = error && error.code;
    if (code === "INTERVIEW_EXTRACTION_TIMEOUT") {
      return createExtractionError(504, code, "Interview extraction timed out");
    }
    if (code === "INTERVIEW_EXTRACTION_RATE_LIMITED") {
      return createExtractionError(
        429,
        code,
        "Interview extraction is temporarily rate limited",
      );
    }
    if (code === "INTERVIEW_EXTRACTION_UNAVAILABLE") {
      return createExtractionError(
        503,
        code,
        "Interview extraction is unavailable",
      );
    }
    if (code === "INTERVIEW_EXTRACTION_INVALID_OUTPUT") {
      return createExtractionError(
        502,
        code,
        "The extraction provider returned invalid data",
      );
    }

    return createExtractionError(
      502,
      "INTERVIEW_EXTRACTION_FAILED",
      "Interview extraction failed",
    );
  }

  function validateEvidence(data, transcript, questions) {
    const questionById = new Map(
      questions.map((question) => [question.id, question]),
    );
    const details = data.candidateDetails;
    for (const value of Object.values(details)) {
      if (value !== null && !containsTranscriptEvidence(transcript, value)) {
        return false;
      }
    }

    for (const answer of data.answers) {
      if (!containsTranscriptEvidence(transcript, answer.evidence)) {
        return false;
      }
      if (answer.matchStatus === "MATCHED") {
        const preparedQuestion = questionById.get(answer.assessmentQuestionId);
        if (
          !preparedQuestion ||
          normalizeText(preparedQuestion.questionText) !==
            normalizeText(answer.questionText)
        ) {
          return false;
        }
      }
    }
    if (
      data.hrFeedback &&
      !containsTranscriptEvidence(transcript, data.hrFeedback.evidence)
    ) {
      return false;
    }
    if (
      data.overallRating &&
      (!containsTranscriptEvidence(transcript, data.overallRating.evidence) ||
        !explicitlyStatesRating(
          data.overallRating.score,
          data.overallRating.evidence,
        ))
    ) {
      return false;
    }

    return true;
  }

  async function claimExtraction(context) {
    let existing = await getRecord(context.audioNote.id);
    if (!existing) {
      try {
        existing = await prismaClient.interviewExtraction.create({
          data: {
            candidateId: context.assessment.candidateId,
            assessmentId: context.assessment.id,
            audioNoteId: context.audioNote.id,
            status: "PENDING",
          },
          select: EXTRACTION_SELECT,
        });
      } catch (error) {
        if (error.code !== "P2002") {
          throw error;
        }
        existing = await getRecord(context.audioNote.id);
        if (!existing) {
          throw error;
        }
      }
    }

    if (existing.status === "COMPLETED") {
      return { extraction: existing, claimed: false };
    }
    if (
      existing.status === "PROCESSING" ||
      activeRuns.has(context.audioNote.id)
    ) {
      throw createExtractionError(
        409,
        "INTERVIEW_EXTRACTION_IN_PROGRESS",
        "Interview extraction is already in progress",
      );
    }

    const runId = randomUUID();
    const startedAt = new Date();
    const claim = await prismaClient.interviewExtraction.updateMany({
      where: {
        id: existing.id,
        status: { in: ["PENDING", "FAILED"] },
      },
      data: {
        status: "PROCESSING",
        extractionStartedAt: startedAt,
        errorCode: null,
        runId,
        proposedHrFeedback: null,
        proposedHrFeedbackEvidence: null,
        proposedOverallRating: null,
        reviewedHrFeedback: null,
        reviewedHrFeedbackEvidence: null,
        reviewedOverallRating: null,
        reviewedRatingReason: null,
        reviewedRatingEvidence: null,
        provider: null,
        model: null,
        extractedAt: null,
        reviewedAt: null,
        reviewedById: null,
        confirmedAt: null,
        confirmedById: null,
      },
    });
    if (claim.count !== 1) {
      const current = await getRecord(context.audioNote.id);
      if (current && current.status === "COMPLETED") {
        return { extraction: current, claimed: false };
      }
      throw createExtractionError(
        409,
        "INTERVIEW_EXTRACTION_IN_PROGRESS",
        "Interview extraction is already in progress",
      );
    }

    return {
      extraction: { ...existing, id: existing.id },
      claimed: true,
      runId,
      startedAt,
    };
  }

  async function completeExtraction(
    extractionId,
    runId,
    generated,
    startedAt,
    { candidateId, assessmentId, audioId },
  ) {
    const completion = await prismaClient.$transaction(async (transaction) => {
      const result = await transaction.interviewExtraction.updateMany({
        where: {
          id: extractionId,
          status: "PROCESSING",
          runId,
        },
        data: {
          status: "COMPLETED",
          proposedCandidateDetails: generated.candidateDetails,
          proposedAnswers: generated.answers,
          proposedHrFeedback: generated.hrFeedback
            ? generated.hrFeedback.text
            : null,
          proposedHrFeedbackEvidence: generated.hrFeedback
            ? generated.hrFeedback.evidence
            : null,
          proposedOverallRating: generated.overallRating
            ? generated.overallRating.score
            : null,
          proposedRatingReason: generated.overallRating
            ? generated.overallRating.reason
            : null,
          proposedRatingEvidence: generated.overallRating
            ? generated.overallRating.evidence
            : null,
          provider: generated.metadata.provider,
          model: generated.metadata.model,
          extractionStartedAt: startedAt,
          extractedAt: new Date(),
          errorCode: null,
          runId: null,
        },
      });

      if (result.count === 1) {
        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "INTERVIEW_EXTRACTION_COMPLETED",
          description: "AI interview extraction completed",
          metadata: {
            assessmentId,
            audioNoteId: audioId,
            extractionId,
            answerCount: generated.answers.length,
          },
        });
      }

      return result;
    });
    if (completion.count !== 1) {
      const current = await getRecordById(extractionId);
      if (current && current.status === "COMPLETED") {
        return current;
      }
      throw createExtractionError(
        409,
        "INTERVIEW_EXTRACTION_STATE_CHANGED",
        "Interview extraction state changed; retrieve its current status",
      );
    }

    return getRecordById(extractionId);
  }

  async function getRecordById(id) {
    return prismaClient.interviewExtraction.findUnique({
      where: { id },
      select: EXTRACTION_SELECT,
    });
  }

  async function validateReviewedAnswers(answers, context) {
    const preparedIds = new Set(
      context.assessment.questions.map((question) => question.id),
    );
    for (const answer of answers) {
      if (
        answer.matchStatus === "MATCHED" &&
        !preparedIds.has(answer.assessmentQuestionId)
      ) {
        throw createExtractionError(
          400,
          "INTERVIEW_EXTRACTION_QUESTION_MISMATCH",
          "A reviewed answer references a question outside this assessment",
        );
      }
    }
  }

  return {
    async startExtraction({ candidateId, assessmentId, audioId }) {
      const context = await findOwnedContext(
        candidateId,
        assessmentId,
        audioId,
      );
      if (!context) {
        return null;
      }
      if (
        context.audioNote.transcriptionStatus !== "COMPLETED" ||
        typeof context.audioNote.transcript !== "string" ||
        !context.audioNote.transcript.trim()
      ) {
        throw createExtractionError(
          409,
          "INTERVIEW_TRANSCRIPT_NOT_READY",
          "A completed transcription is required before extraction",
        );
      }

      const existing = await getRecord(context.audioNote.id);
      if (existing && existing.status === "COMPLETED") {
        return toResponse(existing);
      }
      if (
        (existing && existing.status === "PROCESSING") ||
        activeRuns.has(audioId)
      ) {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_IN_PROGRESS",
          "Interview extraction is already in progress",
        );
      }
      if (!extractor || typeof extractor.extract !== "function") {
        throw createExtractionError(
          503,
          "INTERVIEW_EXTRACTION_UNAVAILABLE",
          "Interview extraction is not configured",
        );
      }

      const claim = await claimExtraction(context);
      if (!claim.claimed) {
        return toResponse(claim.extraction);
      }

      const { extraction, runId, startedAt } = claim;
      activeRuns.set(audioId, runId);
      const abortController = new AbortController();
      let timeoutId;
      let timeoutError = null;
      const extractionPromise = Promise.resolve().then(() =>
        extractor.extract({
          transcript: context.audioNote.transcript,
          questions: context.assessment.questions,
          signal: abortController.signal,
        }),
      );
      const releaseActiveRun = () => {
        if (activeRuns.get(audioId) === runId) {
          activeRuns.delete(audioId);
        }
      };
      extractionPromise.then(releaseActiveRun, releaseActiveRun);

      let generated;
      try {
        generated = await Promise.race([
          extractionPromise,
          new Promise((resolve, reject) => {
            timeoutId = setTimeout(() => {
              timeoutError = createExtractionError(
                504,
                "INTERVIEW_EXTRACTION_TIMEOUT",
                "Interview extraction timed out",
              );
              abortController.abort();
              reject(timeoutError);
            }, timeoutMs);
          }),
        ]);
      } catch (error) {
        abortController.abort();
        const publicError = timeoutError || toPublicProviderError(error);
        await failExtraction(extraction.id, runId, publicError.code);
        throw publicError;
      } finally {
        clearTimeout(timeoutId);
      }

      const parsed = interviewExtractionOutputSchema.safeParse({
        candidateDetails: generated && generated.candidateDetails,
        answers: generated && generated.answers,
        hrFeedback: generated && generated.hrFeedback,
        overallRating: generated && generated.overallRating,
      });
      const provider =
        generated && generated.metadata && generated.metadata.provider;
      const model = generated && generated.metadata && generated.metadata.model;
      if (
        !parsed.success ||
        provider !== "google-gemini" ||
        typeof model !== "string" ||
        !model.trim() ||
        !validateEvidence(
          parsed.data,
          context.audioNote.transcript,
          context.assessment.questions,
        )
      ) {
        const invalidOutput = createExtractionError(
          502,
          "INTERVIEW_EXTRACTION_INVALID_OUTPUT",
          "The extraction provider returned invalid data",
        );
        await failExtraction(extraction.id, runId, invalidOutput.code);
        throw invalidOutput;
      }

      try {
        const completed = await completeExtraction(
          extraction.id,
          runId,
          {
            ...parsed.data,
            metadata: {
              provider,
              model: model.trim(),
            },
          },
          startedAt,
          { candidateId, assessmentId, audioId },
        );
        return toResponse(completed);
      } catch (error) {
        if (error.code !== "INTERVIEW_EXTRACTION_STATE_CHANGED") {
          await failExtraction(
            extraction.id,
            runId,
            "INTERVIEW_EXTRACTION_FAILED",
          );
        }
        throw error;
      }
    },

    async getExtraction({ candidateId, assessmentId, audioId }) {
      const context = await findOwnedContext(
        candidateId,
        assessmentId,
        audioId,
      );
      if (!context) {
        return null;
      }
      const extraction = await getRecord(audioId);
      return extraction ? toResponse(extraction) : null;
    },

    async reviewExtraction({
      candidateId,
      assessmentId,
      audioId,
      userId,
      actor,
      updates,
    }) {
      const context = await findOwnedContext(
        candidateId,
        assessmentId,
        audioId,
      );
      if (!context) {
        return null;
      }
      const extraction = await getRecord(audioId);
      if (!extraction) {
        return null;
      }
      if (extraction.status !== "COMPLETED") {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_NOT_COMPLETED",
          "Only completed extractions can be reviewed",
        );
      }
      if (extraction.confirmedAt) {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_ALREADY_CONFIRMED",
          "A confirmed extraction cannot be changed",
        );
      }

      const current = {
        candidateDetails: extraction.reviewedAt
          ? extraction.reviewedCandidateDetails
          : extraction.proposedCandidateDetails,
        answers: extraction.reviewedAt
          ? extraction.reviewedAnswers
          : extraction.proposedAnswers,
        hrFeedback: extraction.reviewedAt
          ? extraction.reviewedHrFeedback === null
            ? null
            : {
                text: extraction.reviewedHrFeedback,
                evidence: extraction.reviewedHrFeedbackEvidence,
              }
          : extraction.proposedHrFeedback === null
            ? null
            : {
                text: extraction.proposedHrFeedback,
                evidence: extraction.proposedHrFeedbackEvidence,
              },
        overallRating: extraction.reviewedAt
          ? extraction.reviewedOverallRating === null
            ? null
            : {
                score: extraction.reviewedOverallRating,
                reason: extraction.reviewedRatingReason,
                evidence: extraction.reviewedRatingEvidence,
              }
          : extraction.proposedOverallRating === null
            ? null
            : {
                score: extraction.proposedOverallRating,
                reason: extraction.proposedRatingReason,
                evidence: extraction.proposedRatingEvidence,
              },
      };
      const reviewed = {
        candidateDetails: {
          ...current.candidateDetails,
          ...(updates.candidateDetails || {}),
        },
        answers:
          updates.answers === undefined ? current.answers : updates.answers,
        hrFeedback:
          updates.hrFeedback === undefined
            ? current.hrFeedback
            : updates.hrFeedback,
        overallRating:
          updates.overallRating === undefined
            ? current.overallRating
            : updates.overallRating,
      };

      if (updates.answers !== undefined) {
        const originalAnswers = extraction.proposedAnswers;

        const matchingChanged =
          !Array.isArray(originalAnswers) ||
          updates.answers.length !== originalAnswers.length ||
          updates.answers.some((answer, index) => {
            const original = originalAnswers[index];

            return (
              !original ||
              answer.matchStatus !== original.matchStatus ||
              answer.assessmentQuestionId !== original.assessmentQuestionId
            );
          });

        if (matchingChanged) {
          throw createExtractionError(
            400,
            "INTERVIEW_EXTRACTION_MATCHING_LOCKED",
            "AI-generated question matching cannot be changed",
          );
        }
      }

      const parsed = reviewedInterviewExtractionSchema.safeParse(reviewed);
      if (!parsed.success) {
        throw createExtractionError(
          400,
          "INTERVIEW_EXTRACTION_INVALID_REVIEW",
          "Reviewed extraction data is invalid",
        );
      }
      await validateReviewedAnswers(parsed.data.answers, context);

      const saved = await prismaClient.$transaction(async (transaction) => {
        const result = await transaction.interviewExtraction.updateMany({
          where: {
            id: extraction.id,
            status: "COMPLETED",
            confirmedAt: null,
          },
          data: {
            reviewedCandidateDetails: parsed.data.candidateDetails,
            reviewedAnswers: parsed.data.answers,
            reviewedHrFeedback: parsed.data.hrFeedback
              ? parsed.data.hrFeedback.text
              : null,
            reviewedHrFeedbackEvidence: parsed.data.hrFeedback
              ? parsed.data.hrFeedback.evidence
              : null,
            reviewedOverallRating: parsed.data.overallRating
              ? parsed.data.overallRating.score
              : null,
            reviewedRatingReason: parsed.data.overallRating
              ? parsed.data.overallRating.reason
              : null,
            reviewedRatingEvidence: parsed.data.overallRating
              ? parsed.data.overallRating.evidence
              : null,
            reviewedAt: new Date(),
            reviewedById: userId,
          },
        });

        if (result.count === 1) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "INTERVIEW_REVIEW_SAVED",
            description: "HR interview review saved",
            actor,
            metadata: {
              assessmentId,
              audioNoteId: audioId,
              extractionId: extraction.id,
              editedSections: Object.keys(updates),
            },
          });
        }

        return result;
      });
      if (saved.count !== 1) {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_ALREADY_CONFIRMED",
          "A confirmed extraction cannot be changed",
        );
      }

      return toResponse(await getRecordById(extraction.id));
    },

    async confirmExtraction({
      candidateId,
      assessmentId,
      audioId,
      userId,
      actor,
    }) {
      const context = await findOwnedContext(
        candidateId,
        assessmentId,
        audioId,
      );
      if (!context) {
        return null;
      }
      const extraction = await getRecord(audioId);
      if (!extraction) {
        return null;
      }
      if (extraction.status !== "COMPLETED") {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_NOT_COMPLETED",
          "Only completed extractions can be confirmed",
        );
      }
      if (extraction.confirmedAt) {
        return toResponse(extraction);
      }
      if (
        !extraction.reviewedAt ||
        !extraction.reviewedCandidateDetails ||
        !extraction.reviewedAnswers
      ) {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_REVIEW_REQUIRED",
          "Review the extraction before confirming it",
        );
      }

      const answers = extraction.reviewedAnswers;
      if (answers.some((answer) => !answer.questionText)) {
        throw createExtractionError(
          409,
          "INTERVIEW_EXTRACTION_REVIEW_INCOMPLETE",
          "Add question text to every unmatched or uncertain answer before confirming",
        );
      }
      await validateReviewedAnswers(answers, context);

      const confirmedAt = new Date();
      try {
        await prismaClient.$transaction(async (transaction) => {
          const claim = await transaction.interviewExtraction.updateMany({
            where: {
              id: extraction.id,
              candidateId,
              assessmentId,
              status: "COMPLETED",
              reviewedAt: { not: null },
              confirmedAt: null,
            },
            data: {
              confirmedAt,
              confirmedById: userId,
            },
          });
          if (claim.count !== 1) {
            const currentRecord =
              await transaction.interviewExtraction.findUnique({
                where: { id: extraction.id },
                select: EXTRACTION_SELECT,
              });
            if (currentRecord && currentRecord.confirmedAt) {
              return;
            }
            throw createExtractionError(
              409,
              "INTERVIEW_EXTRACTION_REVIEW_REQUIRED",
              "Review the extraction before confirming it",
            );
          }

          const candidateUpdates = Object.fromEntries(
            Object.entries(extraction.reviewedCandidateDetails).filter(
              ([, value]) => value !== null,
            ),
          );
          if (candidateUpdates.email) {
            const duplicateCandidate = await transaction.candidate.findFirst({
              where: {
                id: { not: candidateId },
                email: {
                  equals: candidateUpdates.email,
                  mode: "insensitive",
                },
              },
              select: { id: true },
            });
            if (duplicateCandidate) {
              throw createExtractionError(
                409,
                "CANDIDATE_EMAIL_CONFLICT",
                "The reviewed email belongs to another candidate",
              );
            }
          }
          if (Object.keys(candidateUpdates).length > 0) {
            await transaction.candidate.update({
              where: { id: candidateId },
              data: candidateUpdates,
            });
          }

          const preparedIds = new Set(
            context.assessment.questions.map((question) => question.id),
          );
          const customQuestions = [];
          const nextDisplayOrder =
            Math.max(
              -1,
              ...context.assessment.questions.map(
                (question) => question.displayOrder,
              ),
            ) + 1;
          for (const answer of answers) {
            if (answer.matchStatus === "MATCHED") {
              if (!preparedIds.has(answer.assessmentQuestionId)) {
                throw createExtractionError(
                  400,
                  "INTERVIEW_EXTRACTION_QUESTION_MISMATCH",
                  "A reviewed answer references a question outside this assessment",
                );
              }
              const update = await transaction.assessmentQuestion.updateMany({
                where: {
                  id: answer.assessmentQuestionId,
                  assessmentId,
                },
                data: {
                  answerText: answer.answerText,
                  questionAskedText: answer.questionText,
                  status: "ASKED",
                },
              });
              if (update.count !== 1) {
                throw createExtractionError(
                  409,
                  "INTERVIEW_EXTRACTION_QUESTION_MISMATCH",
                  "A reviewed answer references a question outside this assessment",
                );
              }
              const previousQuestion = context.assessment.questions.find(
                (question) => question.id === answer.assessmentQuestionId,
              );
              if (previousQuestion.status !== "ASKED") {
                await recordCandidateActivity(transaction, {
                  candidateId,
                  eventType: "ASSESSMENT_QUESTION_STATUS_CHANGED",
                  description: "Assessment question marked as asked",
                  actor,
                  metadata: {
                    assessmentId,
                    assessmentQuestionId: answer.assessmentQuestionId,
                    previousStatus: previousQuestion.status,
                    newStatus: "ASKED",
                  },
                });
              }
            } else {
              customQuestions.push({
                assessmentId,
                interviewQuestionId: null,
                questionText: answer.questionText,
                answerText: answer.answerText,
                displayOrder: nextDisplayOrder + customQuestions.length,
                status: "ASKED",
              });
            }
          }
          if (customQuestions.length > 0) {
            await transaction.assessmentQuestion.createMany({
              data: customQuestions,
            });
          }

          const assessmentUpdates = {};
          if (extraction.reviewedHrFeedback !== null) {
            assessmentUpdates.hrFeedback = extraction.reviewedHrFeedback;
          }
          if (extraction.reviewedOverallRating !== null) {
            assessmentUpdates.overallRating = extraction.reviewedOverallRating;
            assessmentUpdates.ratingReason = extraction.reviewedRatingReason;
          }
          if (Object.keys(assessmentUpdates).length > 0) {
            await transaction.assessment.update({
              where: { id: assessmentId },
              data: assessmentUpdates,
            });
          }

          if (Object.keys(candidateUpdates).length > 0) {
            await recordCandidateActivity(transaction, {
              candidateId,
              eventType: "CANDIDATE_UPDATED",
              description: "Candidate details updated from interview review",
              actor,
              metadata: {
                changedFields: Object.keys(candidateUpdates),
                assessmentId,
                extractionId: extraction.id,
              },
            });
          }

          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "INTERVIEW_REVIEW_CONFIRMED",
            description: "HR interview review confirmed",
            actor,
            metadata: {
              assessmentId,
              audioNoteId: audioId,
              extractionId: extraction.id,
              answerCount: answers.length,
              addedQuestionCount: customQuestions.length,
            },
          });
        });
      } catch (error) {
        if (error.code === "P2002") {
          throw createExtractionError(
            409,
            "CANDIDATE_EMAIL_CONFLICT",
            "The reviewed email belongs to another candidate",
          );
        }
        throw error;
      }

      return toResponse(await getRecord(audioId));
    },
  };
}

module.exports = createInterviewExtractionService;
