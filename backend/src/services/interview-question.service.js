const {
  questionGenerationOutputSchema,
  questionGeneratorMetadataSchema,
} = require("../validators/interview-question.validators");
const {
  resumeProfileSchema,
} = require("../validators/resume-profile.validators");
const { recordCandidateActivity } = require("./candidate-activity.service");

const QUESTION_SELECT = {
  id: true,
  questionSetId: true,
  generatedQuestionText: true,
  questionText: true,
  keyPointsToListenFor: true,
  category: true,
  rationale: true,
  sourceType: true,
  sourceEvidence: true,
  displayOrder: true,
  selected: true,
  createdById: true,
  editedAt: true,
  editedById: true,
  createdAt: true,
  updatedAt: true,
};

const QUESTION_SET_SELECT = {
  id: true,
  candidateId: true,
  resumeProfileId: true,
  jobTitle: true,
  department: true,
  jobDescription: true,
  roleRequirements: true,
  provider: true,
  model: true,
  generatorVersion: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  questions: {
    select: QUESTION_SELECT,
    orderBy: { displayOrder: "asc" },
  },
};

const DEFAULT_GENERATION_TIMEOUT_MS = 120000;

function createQuestionError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function getGenerationTimeoutMs(configuredTimeoutMs) {
  const rawTimeout =
    configuredTimeoutMs === undefined
      ? process.env.RESUME_PROFILE_PROCESSING_TIMEOUT_MS
      : configuredTimeoutMs;
  const timeoutMs =
    rawTimeout === undefined
      ? DEFAULT_GENERATION_TIMEOUT_MS
      : Number(rawTimeout);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error(
      "RESUME_PROFILE_PROCESSING_TIMEOUT_MS must be a positive integer",
    );
  }

  return timeoutMs;
}

function mapGeneratorError(error) {
  if (error && error.code === "PARSER_TIMEOUT") {
    return createQuestionError(
      504,
      "QUESTION_GENERATION_TIMEOUT",
      "Question generation timed out",
    );
  }
  if (error && error.code === "PARSER_RATE_LIMITED") {
    return createQuestionError(
      429,
      "QUESTION_GENERATION_RATE_LIMITED",
      "Question generation is temporarily rate limited",
    );
  }
  if (error && error.code === "PARSER_UNAVAILABLE") {
    return createQuestionError(
      503,
      "QUESTION_GENERATION_UNAVAILABLE",
      "Question generation is temporarily unavailable",
    );
  }
  if (error && error.code === "PARSER_INVALID_OUTPUT") {
    return createQuestionError(
      502,
      "QUESTION_GENERATION_INVALID_OUTPUT",
      "The question generator returned invalid data",
    );
  }
  return createQuestionError(
    502,
    "QUESTION_GENERATION_FAILED",
    "Question generation failed",
  );
}

function collectSourceValues(value, values = []) {
  if (typeof value === "string" && value.trim()) {
    values.push(value.trim());
  } else if (typeof value === "number" || typeof value === "boolean") {
    values.push(String(value));
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectSourceValues(item, values));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((item) => collectSourceValues(item, values));
  }
  return values;
}

function evidenceMatches(question, profile, roleContext) {
  const sources =
    question.sourceType === "RESUME"
      ? collectSourceValues(profile)
      : Object.values(roleContext).filter((value) => typeof value === "string");
  const evidence = question.sourceEvidence.toLocaleLowerCase();
  return sources.some((source) =>
    source.toLocaleLowerCase().includes(evidence),
  );
}

function evidenceMatchesText(question, sourceText) {
  return (
    typeof sourceText === "string" &&
    sourceText
      .toLocaleLowerCase()
      .includes(question.sourceEvidence.toLocaleLowerCase())
  );
}

function coversRequiredContext(questions, roleContext) {
  const resumeCovered = questions.some(
    (question) => question.sourceType === "RESUME",
  );
  const titleCovered = questions.some(
    (question) =>
      question.sourceType === "ROLE" &&
      evidenceMatchesText(question, roleContext.jobTitle),
  );
  const descriptionCovered =
    !roleContext.jobDescription ||
    questions.some(
      (question) =>
        question.sourceType === "ROLE" &&
        evidenceMatchesText(question, roleContext.jobDescription),
    );

  return resumeCovered && titleCovered && descriptionCovered;
}

function createInterviewQuestionService({
  prismaClient,
  questionGenerator = null,
  generationTimeoutMs,
}) {
  const timeoutMs = getGenerationTimeoutMs(generationTimeoutMs);

  async function findQuestionSet(candidateId, questionSetId) {
    return prismaClient.interviewQuestionSet.findFirst({
      where: { id: questionSetId, candidateId },
      select: QUESTION_SET_SELECT,
    });
  }

  async function findQuestion(candidateId, questionSetId, questionId) {
    const questionSet = await findQuestionSet(candidateId, questionSetId);
    if (!questionSet) {
      return null;
    }

    return prismaClient.interviewQuestion.findFirst({
      where: { id: questionId, questionSetId },
      select: QUESTION_SELECT,
    });
  }

  async function generateQuestions(profile, roleContext) {
    if (
      !questionGenerator ||
      typeof questionGenerator.generate !== "function"
    ) {
      throw createQuestionError(
        503,
        "QUESTION_GENERATOR_UNAVAILABLE",
        "Question generation is unavailable until Gemini is configured",
      );
    }

    const abortController = new AbortController();
    let timeoutId;
    let timeoutError = null;
    try {
      const generated = await Promise.race([
        Promise.resolve().then(() =>
          questionGenerator.generate({
            confirmedProfile: profile,
            roleContext,
            signal: abortController.signal,
          }),
        ),
        new Promise((resolve, reject) => {
          timeoutId = setTimeout(() => {
            timeoutError = new Error("Question generation timed out");
            abortController.abort();
            reject(timeoutError);
          }, timeoutMs);
        }),
      ]);

      const questionsResult = questionGenerationOutputSchema.safeParse({
        questions: generated && generated.questions,
      });
      const metadataResult = questionGeneratorMetadataSchema.safeParse(
        generated && generated.metadata,
      );
      if (
        !questionsResult.success ||
        !metadataResult.success ||
        questionsResult.data.questions.some(
          (question) => !evidenceMatches(question, profile, roleContext),
        ) ||
        !coversRequiredContext(questionsResult.data.questions, roleContext)
      ) {
        throw createQuestionError(
          502,
          "QUESTION_GENERATION_INVALID_OUTPUT",
          "The question generator returned invalid or unsupported data",
        );
      }

      return {
        questions: questionsResult.data.questions,
        metadata: metadataResult.data,
      };
    } catch (error) {
      abortController.abort();
      if (timeoutError) {
        throw createQuestionError(
          504,
          "QUESTION_GENERATION_TIMEOUT",
          "Question generation timed out",
        );
      }
      if (error && error.statusCode && error.publicMessage) {
        throw error;
      }
      throw mapGeneratorError(error);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return {
    async generateQuestionSet({
      candidateId,
      resumeId,
      userId,
      actor,
      roleContext,
    }) {
      const resume = await prismaClient.resume.findFirst({
        where: { id: resumeId, candidateId },
        select: {
          id: true,
          profile: {
            select: {
              id: true,
              reviewStatus: true,
              reviewedProfile: true,
            },
          },
        },
      });
      if (!resume) {
        return null;
      }

      const profile = resume.profile;
      if (
        !profile ||
        profile.reviewStatus !== "CONFIRMED" ||
        !profile.reviewedProfile
      ) {
        throw createQuestionError(
          409,
          "RESUME_PROFILE_NOT_CONFIRMED",
          "A confirmed resume profile is required to generate questions",
        );
      }

      const validatedProfile = resumeProfileSchema.safeParse(
        profile.reviewedProfile,
      );
      if (!validatedProfile.success) {
        throw createQuestionError(
          500,
          "RESUME_PROFILE_DATA_INVALID",
          "The confirmed resume profile is invalid",
        );
      }

      const generated = await generateQuestions(
        validatedProfile.data,
        roleContext,
      );

      return prismaClient.$transaction(async (transaction) => {
        const questionSet = await transaction.interviewQuestionSet.create({
          data: {
            candidateId,
            resumeProfileId: profile.id,
            jobTitle: roleContext.jobTitle,
            department: roleContext.department || null,
            jobDescription: roleContext.jobDescription || null,
            roleRequirements: roleContext.roleRequirements || null,
            provider: generated.metadata.provider,
            model: generated.metadata.model,
            generatorVersion: generated.metadata.generatorVersion,
            createdById: userId,
            questions: {
              create: generated.questions.map((question, displayOrder) => ({
                generatedQuestionText: question.questionText,
                questionText: question.questionText,
                keyPointsToListenFor: question.keyPointsToListenFor,
                category: question.category,
                rationale: question.rationale,
                sourceType: question.sourceType,
                sourceEvidence: question.sourceEvidence,
                displayOrder,
              })),
            },
          },
          select: QUESTION_SET_SELECT,
        });

        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "QUESTION_SET_GENERATED",
          description: "Screening question set generated",
          actor,
          metadata: {
            questionSetId: questionSet.id,
            questionCount: generated.questions.length,
          },
        });

        const candidate = await transaction.candidate.findUnique({
          where: { id: candidateId },
          select: { currentStatus: true },
        });

        if (
          candidate &&
          ["NEW", "RESUME_REVIEWED"].includes(candidate.currentStatus)
        ) {
          const statusUpdate = await transaction.candidate.updateMany({
            where: {
              id: candidateId,
              currentStatus: candidate.currentStatus,
            },
            data: {
              currentStatus: "HR_SCREENING",
            },
          });

          if (statusUpdate.count === 1) {
            await recordCandidateActivity(transaction, {
              candidateId,
              eventType: "CANDIDATE_STATUS_CHANGED",
              description:
                "Candidate status automatically updated after screening questions were generated",
              metadata: {
                previousStatus: candidate.currentStatus,
                newStatus: "HR_SCREENING",
              },
            });
          }
        }

        return questionSet;
      });
    },

    async listQuestionSets({ candidateId }) {
      const candidate = await prismaClient.candidate.findUnique({
        where: { id: candidateId },
        select: { id: true },
      });
      if (!candidate) {
        return null;
      }

      return prismaClient.interviewQuestionSet.findMany({
        where: { candidateId },
        select: QUESTION_SET_SELECT,
        orderBy: { createdAt: "desc" },
      });
    },

    getQuestionSet({ candidateId, questionSetId }) {
      return findQuestionSet(candidateId, questionSetId);
    },

    async addQuestion({ candidateId, questionSetId, userId, actor, question }) {
      const questionSet = await findQuestionSet(candidateId, questionSetId);
      if (!questionSet) {
        return null;
      }
      const lastQuestion = await prismaClient.interviewQuestion.findFirst({
        where: { questionSetId },
        select: { displayOrder: true },
        orderBy: { displayOrder: "desc" },
      });

      return prismaClient.$transaction(async (transaction) => {
        const created = await transaction.interviewQuestion.create({
          data: {
            questionSetId,
            generatedQuestionText: null,
            questionText: question.questionText,
            category: question.category,
            rationale: question.rationale,
            sourceType: "MANUAL",
            sourceEvidence: question.sourceEvidence || null,
            displayOrder: lastQuestion ? lastQuestion.displayOrder + 1 : 0,
            createdById: userId,
          },
          select: QUESTION_SELECT,
        });

        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "QUESTION_SET_UPDATED",
          description: "Screening question added",
          actor,
          metadata: { questionSetId, questionId: created.id },
        });

        return created;
      });
    },

    async editQuestion({
      candidateId,
      questionSetId,
      questionId,
      userId,
      actor,
      updates,
    }) {
      const existing = await findQuestion(
        candidateId,
        questionSetId,
        questionId,
      );
      if (!existing) {
        return null;
      }

      return prismaClient.$transaction(async (transaction) => {
        const result = await transaction.interviewQuestion.updateMany({
          where: { id: questionId, questionSetId },
          data: {
            ...updates,
            editedAt: new Date(),
            editedById: userId,
          },
        });
        if (result.count !== 1) {
          return null;
        }

        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "QUESTION_SET_UPDATED",
          description: "Screening question updated",
          actor,
          metadata: {
            questionSetId,
            questionId,
            changedFields: Object.keys(updates),
          },
        });

        return transaction.interviewQuestion.findFirst({
          where: { id: questionId, questionSetId },
          select: QUESTION_SELECT,
        });
      });
    },

    async deleteQuestion({ candidateId, questionSetId, questionId, actor }) {
      const existing = await findQuestion(
        candidateId,
        questionSetId,
        questionId,
      );
      if (!existing) {
        return null;
      }

      return prismaClient.$transaction(async (transaction) => {
        const result = await transaction.interviewQuestion.deleteMany({
          where: { id: questionId, questionSetId },
        });
        if (result.count !== 1) {
          return null;
        }

        await recordCandidateActivity(transaction, {
          candidateId,
          eventType: "SCREENING_QUESTION_DELETED",
          description: "Screening question deleted",
          actor,
          metadata: { questionSetId, questionId },
        });

        return { id: questionId };
      });
    },

    async setQuestionSelected({
      candidateId,
      questionSetId,
      questionId,
      selected,
      actor,
    }) {
      const existing = await findQuestion(
        candidateId,
        questionSetId,
        questionId,
      );
      if (!existing) {
        return null;
      }
      return prismaClient.$transaction(async (transaction) => {
        const result = await transaction.interviewQuestion.updateMany({
          where: { id: questionId, questionSetId },
          data: { selected },
        });
        if (result.count !== 1) {
          return null;
        }

        if (existing.selected !== selected) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "QUESTION_SET_UPDATED",
            description: selected
              ? "Screening question selected for assessment"
              : "Screening question removed from assessment selection",
            actor,
            metadata: { questionSetId, questionId, selected },
          });
        }

        return transaction.interviewQuestion.findFirst({
          where: { id: questionId, questionSetId },
          select: QUESTION_SELECT,
        });
      });
    },

    async reorderQuestions({ candidateId, questionSetId, questionIds, actor }) {
      const questionSet = await findQuestionSet(candidateId, questionSetId);
      if (!questionSet) {
        return null;
      }

      const existingQuestions = await prismaClient.interviewQuestion.findMany({
        where: { questionSetId },
        select: { id: true, displayOrder: true },
      });
      const existingIds = new Set(
        existingQuestions.map((question) => question.id),
      );
      if (
        questionIds.length !== existingIds.size ||
        questionIds.some((id) => !existingIds.has(id))
      ) {
        throw createQuestionError(
          400,
          "QUESTION_ORDER_INVALID",
          "The order must include every question in this set exactly once",
        );
      }

      const currentOrder = [...existingQuestions]
        .sort((left, right) => left.displayOrder - right.displayOrder)
        .map((question) => question.id);
      const orderChanged = currentOrder.some(
        (id, index) => id !== questionIds[index],
      );
      const maxOrder = existingQuestions.reduce(
        (maximum, question) => Math.max(maximum, question.displayOrder),
        -1,
      );
      const offset = maxOrder + existingQuestions.length + 1;
      return prismaClient.$transaction(async (transaction) => {
        await transaction.interviewQuestion.updateMany({
          where: { questionSetId },
          data: { displayOrder: { increment: offset } },
        });
        for (
          let displayOrder = 0;
          displayOrder < questionIds.length;
          displayOrder += 1
        ) {
          const result = await transaction.interviewQuestion.updateMany({
            where: { id: questionIds[displayOrder], questionSetId },
            data: { displayOrder },
          });
          if (result.count !== 1) {
            throw createQuestionError(
              409,
              "QUESTION_SET_CHANGED",
              "The question set changed while reordering",
            );
          }
        }

        if (orderChanged) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "QUESTION_SET_UPDATED",
            description: "Screening question order updated",
            actor,
            metadata: { questionSetId, questionCount: questionIds.length },
          });
        }

        return transaction.interviewQuestionSet.findFirst({
          where: { id: questionSetId, candidateId },
          select: QUESTION_SET_SELECT,
        });
      });
    },
  };
}

module.exports = createInterviewQuestionService;
