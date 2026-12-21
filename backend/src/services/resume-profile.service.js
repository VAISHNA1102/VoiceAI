const {
  resumeProfileErrorCodeSchema,
  resumeProfileParserMetadataSchema,
  resumeProfileProcessingStatusSchema,
  resumeProfileReviewStatusSchema,
  resumeProfileStoredParserMetadataSchema,
  resumeProfileSchema,
} = require("../validators/resume-profile.validators");
const { recordCandidateActivity } = require("./candidate-activity.service");

const PROFILE_SELECT = {
  id: true,
  resumeId: true,
  processingStatus: true,
  reviewStatus: true,
  proposedProfile: true,
  reviewedProfile: true,
  provider: true,
  model: true,
  parserVersion: true,
  schemaVersion: true,
  attemptCount: true,
  lastErrorCode: true,
  processingStartedAt: true,
  processedAt: true,
  reviewedAt: true,
  reviewedById: true,
  confirmedAt: true,
  confirmedById: true,
  createdAt: true,
  updatedAt: true,
};
const MAX_AUTOMATIC_PARSE_ATTEMPTS = 3;
const DEFAULT_PROCESSING_TIMEOUT_MS = 120000;
const STALE_PROCESSING_MULTIPLIER = 2;
const RETRYABLE_PARSER_ERRORS = new Set([
  "PARSER_TIMEOUT",
  "PARSER_RATE_LIMITED",
  "PARSER_UNAVAILABLE",
]);

function getProcessingTimeoutMs(configuredTimeoutMs) {
  const rawTimeout =
    configuredTimeoutMs === undefined
      ? process.env.RESUME_PROFILE_PROCESSING_TIMEOUT_MS
      : configuredTimeoutMs;
  const timeoutMs =
    rawTimeout === undefined
      ? DEFAULT_PROCESSING_TIMEOUT_MS
      : Number(rawTimeout);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error(
      "RESUME_PROFILE_PROCESSING_TIMEOUT_MS must be a positive integer",
    );
  }

  return timeoutMs;
}

function createProfileError(statusCode, code, publicMessage) {
  const error = new Error(publicMessage);
  error.statusCode = statusCode;
  error.code = code;
  error.publicMessage = publicMessage;
  return error;
}

function validateStoredProfile(profile) {
  if (profile === null || profile === undefined) {
    return null;
  }

  const result = resumeProfileSchema.safeParse(profile);
  if (!result.success) {
    throw createProfileError(
      500,
      "RESUME_PROFILE_DATA_INVALID",
      "Stored resume profile data is invalid",
    );
  }

  return result.data;
}

function validateStoredRecord(record) {
  const metadataResult = resumeProfileStoredParserMetadataSchema.safeParse({
    provider: record.provider,
    model: record.model,
    parserVersion: record.parserVersion,
    schemaVersion: record.schemaVersion,
  });
  const processingStatusResult = resumeProfileProcessingStatusSchema.safeParse(
    record.processingStatus,
  );
  const reviewStatusResult = resumeProfileReviewStatusSchema.safeParse(
    record.reviewStatus,
  );
  const errorCodeResult = resumeProfileErrorCodeSchema.safeParse(
    record.lastErrorCode,
  );

  if (
    !metadataResult.success ||
    !processingStatusResult.success ||
    !reviewStatusResult.success ||
    !errorCodeResult.success
  ) {
    throw createProfileError(
      500,
      "RESUME_PROFILE_DATA_INVALID",
      "Stored resume profile data is invalid",
    );
  }

  const proposedProfile = validateStoredProfile(record.proposedProfile);
  const reviewedProfile = validateStoredProfile(record.reviewedProfile);
  const hasParserMetadata = metadataResult.data.provider !== null;
  const hasReviewedProfile = reviewedProfile !== null;

  if (
    (record.processingStatus === "COMPLETED" &&
      (!proposedProfile || !hasParserMetadata)) ||
    (record.reviewStatus !== "NOT_STARTED" &&
      (!hasReviewedProfile || !record.reviewedAt)) ||
    (record.reviewStatus === "CONFIRMED" && !record.confirmedAt)
  ) {
    throw createProfileError(
      500,
      "RESUME_PROFILE_DATA_INVALID",
      "Stored resume profile data is invalid",
    );
  }

  return {
    ...record,
    proposedProfile,
    reviewedProfile,
  };
}

function safeParserErrorCode(error) {
  const allowedCodes = new Set([
    "PARSER_TIMEOUT",
    "PARSER_RATE_LIMITED",
    "PARSER_UNAVAILABLE",
    "PARSER_INVALID_OUTPUT",
  ]);
  return allowedCodes.has(error && error.code) ? error.code : "PARSER_FAILED";
}

function createResumeProfileService({
  prismaClient,
  profileParser = null,
  processingTimeoutMs: configuredTimeoutMs,
}) {
  const processingTimeoutMs = getProcessingTimeoutMs(configuredTimeoutMs);
  const activeParserRuns = new Map();

  async function findOwnedResume(candidateId, resumeId) {
    return prismaClient.resume.findFirst({
      where: { id: resumeId, candidateId },
      select: {
        id: true,
        extractionStatus: true,
        extractedText: true,
        fileType: true,
      },
    });
  }

  async function findProfile(resumeId) {
    const record = await prismaClient.resumeProfile.findUnique({
      where: { resumeId },
      select: PROFILE_SELECT,
    });
    return record ? validateStoredRecord(record) : null;
  }

  async function claimProfile(resumeId, existing, reprocess) {
    const now = new Date();

    if (!existing) {
      try {
        const record = await prismaClient.resumeProfile.create({
          data: {
            resumeId,
            processingStatus: "PROCESSING",
            reviewStatus: "NOT_STARTED",
            attemptCount: 1,
            processingStartedAt: now,
          },
          select: PROFILE_SELECT,
        });
        return { record: validateStoredRecord(record), claimed: true };
      } catch (error) {
        if (error.code !== "P2002") {
          throw error;
        }

        const concurrentRecord = await findProfile(resumeId);
        if (!concurrentRecord) {
          throw error;
        }
        return { record: concurrentRecord, claimed: false };
      }
    }

    const canRetry =
      existing.processingStatus === "FAILED" &&
      RETRYABLE_PARSER_ERRORS.has(existing.lastErrorCode) &&
      existing.attemptCount < MAX_AUTOMATIC_PARSE_ATTEMPTS;
    const canReprocess =
      existing.processingStatus === "COMPLETED" &&
      reprocess &&
      existing.attemptCount < MAX_AUTOMATIC_PARSE_ATTEMPTS;
    if (!canRetry && !canReprocess) {
      return { record: existing, claimed: false };
    }

    const result = await prismaClient.resumeProfile.updateMany({
      where: {
        id: existing.id,
        processingStatus: existing.processingStatus,
        reviewStatus: "NOT_STARTED",
      },
      data: {
        processingStatus: "PROCESSING",
        attemptCount: { increment: 1 },
        processingStartedAt: now,
        processedAt: null,
        lastErrorCode: null,
      },
    });

    if (result.count !== 1) {
      const concurrentRecord = await findProfile(resumeId);
      if (!concurrentRecord) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_STATE_CHANGED",
          "Resume profile state changed; retry the request",
        );
      }
      return { record: concurrentRecord, claimed: false };
    }

    return {
      record: await findProfile(resumeId),
      claimed: true,
    };
  }

  async function failProcessing(profile, error) {
    const result = await prismaClient.resumeProfile.updateMany({
      where: {
        id: profile.id,
        processingStatus: "PROCESSING",
        reviewStatus: "NOT_STARTED",
        processingStartedAt: profile.processingStartedAt,
      },
      data: {
        processingStatus: "FAILED",
        lastErrorCode: safeParserErrorCode(error),
        processedAt: new Date(),
      },
    });
    return result.count === 1;
  }

  async function parseClaimedResume(resume, profile, candidateId) {
    const abortController = new AbortController();
    const run = { settled: false, finished: false };
    const parserPromise = Promise.resolve().then(() =>
      profileParser.parse({
        extractedText: resume.extractedText,
        fileType: resume.fileType,
        signal: abortController.signal,
      }),
    );
    run.promise = parserPromise;
    activeParserRuns.set(resume.id, run);
    const releaseRun = () => {
      run.finished = true;
      if (run.settled && activeParserRuns.get(resume.id) === run) {
        activeParserRuns.delete(resume.id);
      }
    };
    parserPromise.then(
      () => {
        run.settled = true;
        if (run.finished && activeParserRuns.get(resume.id) === run) {
          activeParserRuns.delete(resume.id);
        }
      },
      () => {
        run.settled = true;
        if (run.finished && activeParserRuns.get(resume.id) === run) {
          activeParserRuns.delete(resume.id);
        }
      },
    );

    let timeoutId;
    let timeoutError = null;
    try {
      let parsed;
      try {
        parsed = await Promise.race([
          parserPromise,
          new Promise((resolve, reject) => {
            timeoutId = setTimeout(() => {
              timeoutError = new Error("Resume profile parsing timed out");
              timeoutError.code = "PARSER_TIMEOUT";
              abortController.abort();
              reject(timeoutError);
            }, processingTimeoutMs);
          }),
        ]);
      } catch (error) {
        abortController.abort();
        const failure = timeoutError || error;
        const failed = await failProcessing(profile, failure);
        if (!failed) {
          throw createProfileError(
            409,
            "RESUME_PROFILE_LEASE_LOST",
            "Resume profile processing was claimed by another request",
          );
        }
        const parserErrorCode = safeParserErrorCode(failure);
        throw createProfileError(
          parserErrorCode === "PARSER_TIMEOUT" ? 504 : 502,
          "RESUME_PROFILE_PARSER_FAILED",
          parserErrorCode === "PARSER_TIMEOUT"
            ? "Resume profile parsing timed out"
            : "Resume profile parsing failed",
        );
      }

      let proposedProfile;
      let metadata;
      try {
        proposedProfile = resumeProfileSchema.parse(parsed.proposedProfile);
        metadata = resumeProfileParserMetadataSchema.parse(parsed.metadata);
      } catch (error) {
        const failed = await failProcessing(profile, {
          code: "PARSER_INVALID_OUTPUT",
        });
        if (!failed) {
          throw createProfileError(
            409,
            "RESUME_PROFILE_LEASE_LOST",
            "Resume profile processing was claimed by another request",
          );
        }
        throw createProfileError(
          502,
          "RESUME_PROFILE_PARSER_INVALID_OUTPUT",
          "The parser returned invalid profile data",
        );
      }

      let updated;
      try {
        updated = await prismaClient.$transaction(async (transaction) => {
          const result = await transaction.resumeProfile.updateMany({
            where: {
              id: profile.id,
              processingStatus: "PROCESSING",
              reviewStatus: "NOT_STARTED",
              processingStartedAt: profile.processingStartedAt,
            },
            data: {
              proposedProfile,
              processingStatus: "COMPLETED",
              provider: metadata.provider,
              model: metadata.model,
              parserVersion: metadata.parserVersion,
              schemaVersion: metadata.schemaVersion,
              lastErrorCode: null,
              processedAt: new Date(),
            },
          });

          // if (result.count === 1) {
          //   await recordCandidateActivity(transaction, {
          //     candidateId,
          //     eventType: "RESUME_PARSING_COMPLETED",
          //     description: "Resume parsing completed",
          //     metadata: {
          //       resumeId: resume.id,
          //       resumeProfileId: profile.id
          //     }
          //   });
          // }

          if (result.count === 1) {
            await recordCandidateActivity(transaction, {
              candidateId,
              eventType: "RESUME_PARSING_COMPLETED",
              description: "Resume parsing completed",
              metadata: {
                resumeId: resume.id,
                resumeProfileId: profile.id,
              },
            });

            const statusUpdate = await transaction.candidate.updateMany({
              where: {
                id: candidateId,
                currentStatus: "NEW",
              },
              data: {
                currentStatus: "RESUME_REVIEWED",
              },
            });

            if (statusUpdate.count === 1) {
              await recordCandidateActivity(transaction, {
                candidateId,
                eventType: "CANDIDATE_STATUS_CHANGED",
                description:
                  "Candidate status automatically updated after resume parsing",
                metadata: {
                  previousStatus: "NEW",
                  newStatus: "RESUME_REVIEWED",
                },
              });
            }
          }

          return result;
        });
      } catch (error) {
        await failProcessing(profile, { code: "PARSER_PERSISTENCE_FAILED" });
        throw error;
      }
      if (updated.count !== 1) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_LEASE_LOST",
          "Resume profile processing was claimed by another request",
        );
      }

      const record = await findProfile(resume.id);
      if (!record) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_STATE_CHANGED",
          "Resume profile state changed; retry the request",
        );
      }
      return validateStoredRecord(record);
    } finally {
      clearTimeout(timeoutId);
      releaseRun();
    }
  }

  async function recoverStaleProcessing(resumeId, existing) {
    if (
      existing.reviewStatus !== "NOT_STARTED" ||
      activeParserRuns.has(resumeId)
    ) {
      return { record: existing, claimed: false };
    }

    const staleBefore = new Date(
      Date.now() - processingTimeoutMs * STALE_PROCESSING_MULTIPLIER,
    );
    if (
      existing.processingStartedAt &&
      existing.processingStartedAt > staleBefore
    ) {
      return { record: existing, claimed: false };
    }

    const where = {
      id: existing.id,
      processingStatus: "PROCESSING",
      reviewStatus: "NOT_STARTED",
      processingStartedAt: existing.processingStartedAt,
    };

    if (existing.attemptCount >= MAX_AUTOMATIC_PARSE_ATTEMPTS) {
      const failed = await prismaClient.resumeProfile.updateMany({
        where,
        data: {
          processingStatus: "FAILED",
          lastErrorCode: "PARSER_TIMEOUT",
          processedAt: new Date(),
        },
      });
      if (failed.count === 1) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_RETRY_EXHAUSTED",
          "The maximum of three parsing attempts has been reached",
        );
      }
    } else {
      const claimed = await prismaClient.resumeProfile.updateMany({
        where,
        data: {
          processingStatus: "PROCESSING",
          attemptCount: { increment: 1 },
          processingStartedAt: new Date(),
          lastErrorCode: null,
          processedAt: null,
        },
      });
      if (claimed.count === 1) {
        const record = await findProfile(resumeId);
        if (!record) {
          throw createProfileError(
            409,
            "RESUME_PROFILE_STATE_CHANGED",
            "Resume profile state changed; retry the request",
          );
        }
        return { record, claimed: true };
      }
    }

    const record = await findProfile(resumeId);
    if (!record) {
      throw createProfileError(
        409,
        "RESUME_PROFILE_STATE_CHANGED",
        "Resume profile state changed; retry the request",
      );
    }
    if (
      record.processingStatus === "FAILED" &&
      record.attemptCount >= MAX_AUTOMATIC_PARSE_ATTEMPTS
    ) {
      throw createProfileError(
        409,
        "RESUME_PROFILE_RETRY_EXHAUSTED",
        "The maximum of three parsing attempts has been reached",
      );
    }
    return { record, claimed: false };
  }

  return {
    async requestParsing({ candidateId, resumeId, reprocess = false }) {
      const resume = await findOwnedResume(candidateId, resumeId);
      if (!resume) {
        return null;
      }

      if (
        resume.extractionStatus !== "COMPLETED" ||
        !resume.extractedText.trim()
      ) {
        throw createProfileError(
          409,
          "RESUME_TEXT_NOT_AVAILABLE",
          "Resume text extraction is not complete",
        );
      }

      if (!profileParser || typeof profileParser.parse !== "function") {
        throw createProfileError(
          503,
          "RESUME_PROFILE_PARSER_UNAVAILABLE",
          "Resume profile parsing is unavailable until an approved parser is configured",
        );
      }

      const existing = await findProfile(resumeId);
      if (existing && reprocess && existing.reviewStatus !== "NOT_STARTED") {
        throw createProfileError(
          409,
          "RESUME_PROFILE_REVIEW_LOCKED",
          "A resume profile cannot be reprocessed after HR review has started",
        );
      }

      if (activeParserRuns.has(resumeId)) {
        if (existing && existing.processingStatus === "PROCESSING") {
          return { profile: existing, reused: true };
        }
        throw createProfileError(
          409,
          "RESUME_PROFILE_PROCESSING_ACTIVE",
          "A previous parser operation is still stopping; retry shortly",
        );
      }

      if (existing && existing.processingStatus === "PROCESSING") {
        const recovery = await recoverStaleProcessing(resumeId, existing);
        if (!recovery.claimed) {
          return { profile: recovery.record, reused: true };
        }
        return {
          profile: await parseClaimedResume(
            resume,
            recovery.record,
            candidateId,
          ),
          reused: false,
        };
      }

      if (
        existing &&
        existing.processingStatus === "FAILED" &&
        !RETRYABLE_PARSER_ERRORS.has(existing.lastErrorCode)
      ) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_RETRY_NOT_ALLOWED",
          "This parsing failure cannot be retried",
        );
      }

      if (
        existing &&
        (existing.processingStatus === "FAILED" ||
          (existing.processingStatus === "COMPLETED" && reprocess)) &&
        existing.attemptCount >= MAX_AUTOMATIC_PARSE_ATTEMPTS
      ) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_RETRY_EXHAUSTED",
          "The maximum of three parsing attempts has been reached",
        );
      }

      if (existing && existing.processingStatus === "COMPLETED" && !reprocess) {
        return { profile: existing, reused: true };
      }

      const claim = await claimProfile(resumeId, existing, reprocess);
      if (!claim.claimed) {
        return { profile: claim.record, reused: true };
      }

      return {
        profile: await parseClaimedResume(resume, claim.record, candidateId),
        reused: false,
      };
    },

    async getProfile({ candidateId, resumeId }) {
      const resume = await findOwnedResume(candidateId, resumeId);
      if (!resume) {
        return null;
      }
      const profile = await findProfile(resumeId);
      if (!profile) {
        throw createProfileError(
          404,
          "RESUME_PROFILE_NOT_FOUND",
          "Resume profile not found",
        );
      }
      return profile;
    },

    async saveReview({ candidateId, resumeId, userId, actor, profile }) {
      const validatedProfile = resumeProfileSchema.parse(profile);
      const resume = await findOwnedResume(candidateId, resumeId);
      if (!resume) {
        return null;
      }

      const existing = await findProfile(resumeId);
      if (!existing) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_NOT_READY",
          "A parsed resume profile is required before HR review",
        );
      }
      if (
        existing.processingStatus !== "COMPLETED" ||
        !existing.proposedProfile
      ) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_NOT_READY",
          "A parsed resume profile is required before HR review",
        );
      }
      if (existing.reviewStatus === "CONFIRMED") {
        throw createProfileError(
          409,
          "RESUME_PROFILE_CONFIRMED",
          "A confirmed resume profile cannot be edited",
        );
      }

      const updated = await prismaClient.$transaction(async (transaction) => {
        const result = await transaction.resumeProfile.updateMany({
          where: {
            id: existing.id,
            reviewStatus: { not: "CONFIRMED" },
            processingStatus: "COMPLETED",
          },
          data: {
            reviewedProfile: validatedProfile,
            reviewStatus: "IN_REVIEW",
            reviewedAt: new Date(),
            reviewedById: userId,
          },
        });

        if (result.count === 1) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "RESUME_REVIEW_SAVED",
            description: "Resume review saved",
            actor,
            metadata: {
              resumeId,
              resumeProfileId: existing.id,
            },
          });
        }

        return result;
      });
      if (updated.count !== 1) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_CONFIRMED",
          "A confirmed resume profile cannot be edited",
        );
      }

      return findProfile(resumeId);
    },

    async confirmProfile({ candidateId, resumeId, userId, actor }) {
      const resume = await findOwnedResume(candidateId, resumeId);
      if (!resume) {
        return null;
      }

      const existing = await findProfile(resumeId);
      if (!existing || !existing.reviewedProfile) {
        throw createProfileError(
          409,
          "RESUME_PROFILE_NOT_REVIEWED",
          "Save an HR-reviewed profile before confirming it",
        );
      }
      if (existing.reviewStatus === "CONFIRMED") {
        return existing;
      }
      if (existing.reviewStatus !== "IN_REVIEW") {
        throw createProfileError(
          409,
          "RESUME_PROFILE_NOT_REVIEWED",
          "Save an HR-reviewed profile before confirming it",
        );
      }

      const updated = await prismaClient.$transaction(async (transaction) => {
        const result = await transaction.resumeProfile.updateMany({
          where: {
            id: existing.id,
            reviewStatus: "IN_REVIEW",
            processingStatus: "COMPLETED",
          },
          data: {
            reviewStatus: "CONFIRMED",
            confirmedAt: new Date(),
            confirmedById: userId,
          },
        });

        if (result.count === 1) {
          await recordCandidateActivity(transaction, {
            candidateId,
            eventType: "RESUME_CONFIRMED",
            description: "Resume profile confirmed",
            actor,
            metadata: {
              resumeId,
              resumeProfileId: existing.id,
            },
          });
        }

        return result;
      });
      if (updated.count !== 1) {
        const concurrentRecord = await findProfile(resumeId);
        if (concurrentRecord && concurrentRecord.reviewStatus === "CONFIRMED") {
          return concurrentRecord;
        }
        throw createProfileError(
          409,
          "RESUME_PROFILE_NOT_REVIEWED",
          "Save an HR-reviewed profile before confirming it",
        );
      }

      return findProfile(resumeId);
    },
  };
}

module.exports = createResumeProfileService;
