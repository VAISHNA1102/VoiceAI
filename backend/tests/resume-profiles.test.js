const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");
const createGeminiResumeProfileParser = require("../src/services/parsing/gemini-resume-profile-parser");
const {
  resumeProfileSchema,
} = require("../src/validators/resume-profile.validators");

const jwtConfig = {
  secret: "resume-profile-tests-secret-at-least-32-bytes",
  expiresIn: "15m",
};
const candidateId = "profile-test-candidate";
const resumeId = "profile-test-resume";
const hrId = "profile-test-hr";

function exampleProfile() {
  return {
    professionalSummary: null,
    currentRole: { title: null, company: null },
    totalExperienceYears: null,
    skills: ["JavaScript"],
    employmentHistory: [],
    education: [],
    projects: [],
    achievements: [],
    certifications: [],
  };
}

function matchesCondition(value, condition) {
  if (condition && typeof condition === "object" && "not" in condition) {
    return value !== condition.not;
  }
  return value === condition;
}

function createFakePrisma(role = "HR") {
  const user = {
    id: hrId,
    name: "Profile HR",
    email: "profile-hr@example.test",
    role,
  };

  const resume = {
    id: resumeId,
    candidateId,
    extractionStatus: "COMPLETED",
    extractedText: "Resume text that must remain private and unchanged",
    fileType: "PDF",
  };

  const profiles = [];
  const activities = [];
  let nextId = 1;
  let nextActivityId = 1;
  let candidateUpdateCalls = 0;

  const candidateRecord = {
    id: candidateId,
    currentStatus: "NEW",
  };

  const prismaClient = {
    user: {
      async findUnique({ where }) {
        return where.id === user.id ? user : null;
      },
    },

    candidate: {
      async findUnique({ where }) {
        return where.id === candidateRecord.id ? { ...candidateRecord } : null;
      },

      async updateMany({ where, data }) {
        if (
          where.id !== candidateRecord.id ||
          candidateRecord.currentStatus !== where.currentStatus
        ) {
          return { count: 0 };
        }

        Object.assign(candidateRecord, data);
        return { count: 1 };
      },

      async update() {
        candidateUpdateCalls += 1;
        throw new Error("Resume profile service must not update candidates");
      },
    },

    resume: {
      async findFirst({ where }) {
        return where.id === resume.id &&
          where.candidateId === resume.candidateId
          ? resume
          : null;
      },
    },

    resumeProfile: {
      async findUnique({ where }) {
        return (
          profiles.find((profile) => profile.resumeId === where.resumeId) ||
          null
        );
      },

      async create({ data }) {
        if (profiles.some((profile) => profile.resumeId === data.resumeId)) {
          const error = new Error("Unique constraint failed");
          error.code = "P2002";
          throw error;
        }

        const now = new Date();

        const profile = {
          id: `profile-${nextId++}`,
          reviewStatus: "NOT_STARTED",
          proposedProfile: null,
          reviewedProfile: null,
          provider: null,
          model: null,
          parserVersion: null,
          schemaVersion: null,
          lastErrorCode: null,
          processingStartedAt: null,
          processedAt: null,
          reviewedAt: null,
          reviewedById: null,
          confirmedAt: null,
          confirmedById: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };

        profiles.push(profile);
        return profile;
      },

      async update({ where, data }) {
        const profile = profiles.find((entry) => entry.id === where.id);

        if (!profile) {
          throw new Error("Profile not found");
        }

        Object.assign(profile, data, { updatedAt: new Date() });
        return profile;
      },

      async updateMany({ where, data }) {
        const profile = profiles.find(
          (entry) =>
            entry.id === where.id &&
            Object.entries(where).every(([key, condition]) =>
              matchesCondition(entry[key], condition),
            ),
        );

        if (!profile) {
          return { count: 0 };
        }

        const updates = { ...data };

        if (updates.attemptCount && updates.attemptCount.increment) {
          updates.attemptCount =
            profile.attemptCount + updates.attemptCount.increment;
        }

        Object.assign(profile, updates, { updatedAt: new Date() });
        return { count: 1 };
      },
    },

    candidateActivity: {
      async create({ data }) {
        const activity = {
          id: `activity-${nextActivityId++}`,
          createdAt: new Date(),
          ...data,
        };

        activities.push(activity);
        return activity;
      },
    },

    async $transaction(callback) {
      return callback(prismaClient);
    },
  };

  return {
    prismaClient,
    profiles,
    activities,
    resume,
    candidateRecord,

    get candidateUpdateCalls() {
      return candidateUpdateCalls;
    },
  };
}

async function startTestServer(app, t) {
  const server = app.listen(0);
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

function tokenFor(subject = hrId) {
  return jwt.sign({}, jwtConfig.secret, { subject, expiresIn: "15m" });
}

function jsonRequest(url, method, body, token = tokenFor()) {
  const headers = { "content-type": "application/json" };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  return fetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("resume profile schema accepts null and empty values and rejects unknown fields", () => {
  assert.equal(resumeProfileSchema.safeParse(exampleProfile()).success, true);
  assert.equal(
    resumeProfileSchema.safeParse({
      ...exampleProfile(),
      inventedField: "not allowed",
    }).success,
    false,
  );
  assert.equal(
    resumeProfileSchema.safeParse({
      ...exampleProfile(),
      totalExperienceYears: "five",
    }).success,
    false,
  );
  assert.equal(
    resumeProfileSchema.safeParse({
      ...exampleProfile(),
      currentRole: { title: null, company: null, extra: true },
    }).success,
    false,
  );
});

test("resume profile APIs require authentication, enforce ownership, and fail closed without a parser", async (t) => {
  const fake = createFakePrisma();
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
  });
  const baseUrl = await startTestServer(app, t);
  const profileUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile`;

  const unauthenticated = await fetch(profileUrl);
  assert.equal(unauthenticated.status, 401);

  const unavailable = await jsonRequest(`${profileUrl}/parse`, "POST", {});
  const unavailableBody = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(unavailableBody.code, "RESUME_PROFILE_PARSER_UNAVAILABLE");
  assert.match(unavailableBody.message, /approved parser is configured/);
  assert.equal(fake.profiles.length, 0);

  const mismatchedCandidate = await fetch(
    `${baseUrl}/api/candidates/other-candidate/resumes/${resumeId}/profile`,
    { headers: { authorization: `Bearer ${tokenFor()}` } },
  );
  assert.equal(mismatchedCandidate.status, 404);

  const nonHrFake = createFakePrisma("RECRUITER");
  const nonHrApp = createApp({
    prismaClient: nonHrFake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
  });
  const nonHrBaseUrl = await startTestServer(nonHrApp, t);
  const forbidden = await fetch(
    `${nonHrBaseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile`,
    { headers: { authorization: `Bearer ${tokenFor()}` } },
  );
  assert.equal(forbidden.status, 403);
});

test("resume profile parsing is idempotent and HR review is preserved and confirmed", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  const profileParser = createGeminiResumeProfileParser({
    apiKey: "",
    model: "test-model",
    client: {
      interactions: {
        async create(request, options) {
          parserCalls += 1;
          assert.equal(request.input, fake.resume.extractedText);
          assert.equal(request.store, false);
          assert.ok(options.signal instanceof AbortSignal);
          return {
            status: "completed",
            output_text: JSON.stringify(exampleProfile()),
          };
        },
      },
    },
  });
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileParser: profileParser,
  });
  const baseUrl = await startTestServer(app, t);
  const profileUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile`;

  const parsed = await jsonRequest(`${profileUrl}/parse`, "POST", {});
  const parsedBody = await parsed.json();
  assert.equal(parsed.status, 200);
  assert.equal(parserCalls, 1);
  assert.equal(fake.profiles.length, 1);
  assert.equal(parsedBody.data.profile.processingStatus, "COMPLETED");
  assert.equal(parsedBody.data.profile.reviewStatus, "NOT_STARTED");
  assert.equal(parsedBody.data.profile.proposedProfile.skills[0], "JavaScript");
  assert.equal(parsedBody.data.profile.provider, "Google Gemini");
  assert.equal(parsedBody.data.profile.model, "test-model");
  assert.equal(parsedBody.data.profile.reviewedProfile, null);
  assert.equal("storagePath" in parsedBody.data.profile, false);
  // assert.deepEqual(
  //   fake.activities.map((activity) => activity.eventType),
  //   ["RESUME_PARSING_COMPLETED"],
  // );

  assert.deepEqual(
    fake.activities.map((activity) => activity.eventType),
    ["RESUME_PARSING_COMPLETED", "CANDIDATE_STATUS_CHANGED"],
  );

  assert.equal(fake.activities[0].actorType, "SYSTEM");
  assert.equal(fake.activities[0].actorName, "System");

  assert.equal(fake.activities[1].actorType, "SYSTEM");
  assert.equal(fake.activities[1].actorName, "System");
  assert.deepEqual(fake.activities[1].metadata, {
    previousStatus: "NEW",
    newStatus: "RESUME_REVIEWED",
  });
  assert.equal(fake.activities[0].actorType, "SYSTEM");
  assert.equal(fake.activities[0].actorName, "System");

  const repeatedParse = await jsonRequest(`${profileUrl}/parse`, "POST", {});
  assert.equal(repeatedParse.status, 200);
  assert.equal((await repeatedParse.json()).data.reused, true);
  assert.equal(parserCalls, 1);
  // assert.equal(fake.activities.length, 1);
  assert.equal(fake.activities.length, 2);

  const reviewedProfile = {
    ...exampleProfile(),
    professionalSummary: "HR-confirmed summary",
    skills: ["JavaScript", "React"],
  };
  const savedReview = await jsonRequest(
    `${profileUrl}/review`,
    "PUT",
    reviewedProfile,
  );
  const savedReviewBody = await savedReview.json();
  assert.equal(savedReview.status, 200);
  assert.equal(savedReviewBody.data.profile.reviewStatus, "IN_REVIEW");
  assert.deepEqual(
    savedReviewBody.data.profile.proposedProfile,
    exampleProfile(),
  );
  assert.deepEqual(
    savedReviewBody.data.profile.reviewedProfile,
    reviewedProfile,
  );

  const invalidReview = await jsonRequest(`${profileUrl}/review`, "PUT", {
    ...reviewedProfile,
    storagePath: "must-not-be-accepted",
  });
  assert.equal(invalidReview.status, 400);

  const reprocess = await jsonRequest(`${profileUrl}/parse`, "POST", {
    reprocess: true,
  });
  assert.equal(reprocess.status, 409);
  assert.equal(parserCalls, 1);
  assert.deepEqual(fake.profiles[0].reviewedProfile, reviewedProfile);

  const confirmed = await jsonRequest(`${profileUrl}/confirm`, "POST", {});
  const confirmedBody = await confirmed.json();
  assert.equal(confirmed.status, 200);
  assert.equal(confirmedBody.data.profile.reviewStatus, "CONFIRMED");
  assert.ok(confirmedBody.data.profile.confirmedAt);
  assert.equal("confirmedById" in confirmedBody.data.profile, false);
  assert.equal(fake.profiles[0].confirmedById, hrId);

    assert.deepEqual(
    fake.activities.map((activity) => activity.eventType),
    [
      "RESUME_PARSING_COMPLETED",
      "CANDIDATE_STATUS_CHANGED",
      "RESUME_REVIEW_SAVED",
      "RESUME_CONFIRMED",
    ],
  );

  // HR review activity
  assert.equal(fake.activities[2].actorName, "Profile HR");

  // Candidate status remains RESUME_REVIEWED after HR confirmation
  assert.equal(fake.candidateRecord.currentStatus, "RESUME_REVIEWED");

  // assert.equal(fake.activities[1].actorName, "Profile HR");
  assert.equal(fake.activities[2].actorName, "Profile HR");

  const editAfterConfirm = await jsonRequest(
    `${profileUrl}/review`,
    "PUT",
    exampleProfile(),
  );
  assert.equal(editAfterConfirm.status, 409);

  const reprocessAfterConfirm = await jsonRequest(
    `${profileUrl}/parse`,
    "POST",
    { reprocess: true },
  );
  assert.equal(reprocessAfterConfirm.status, 409);

  const confirmAgain = await jsonRequest(`${profileUrl}/confirm`, "POST", {});
  assert.equal(confirmAgain.status, 200);
  assert.deepEqual(fake.profiles[0].reviewedProfile, reviewedProfile);
  assert.equal(
    fake.resume.extractedText,
    "Resume text that must remain private and unchanged",
  );
  assert.equal(fake.candidateUpdateCalls, 0);

  const retrieved = await fetch(profileUrl, {
    headers: { authorization: `Bearer ${tokenFor()}` },
  });
  const retrievedBody = await retrieved.json();
  assert.equal(retrieved.status, 200);
  assert.deepEqual(retrievedBody.data.profile.reviewedProfile, reviewedProfile);
  assert.equal("extractedText" in retrievedBody.data.profile, false);
});

test("invalid parser output is rejected and stored only as a sanitized failure", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileParser: createGeminiResumeProfileParser({
      apiKey: "",
      client: {
        interactions: {
          async create() {
            parserCalls += 1;
            return {
              status: "completed",
              output_text: JSON.stringify({
                ...exampleProfile(),
                unsupported: "value",
              }),
            };
          },
        },
      },
    }),
  });
  const baseUrl = await startTestServer(app, t);
  const profileUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile`;

  const response = await jsonRequest(`${profileUrl}/parse`, "POST", {});
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.code, "RESUME_PROFILE_PARSER_INVALID_OUTPUT");
  assert.equal(body.message.includes("unsupported"), false);
  assert.equal(fake.profiles[0].processingStatus, "FAILED");
  assert.equal(fake.profiles[0].lastErrorCode, "PARSER_INVALID_OUTPUT");
  assert.equal(fake.profiles[0].proposedProfile, null);

  const retry = await jsonRequest(`${profileUrl}/parse`, "POST", {
    reprocess: true,
  });
  assert.equal(retry.status, 409);
  assert.equal((await retry.json()).code, "RESUME_PROFILE_RETRY_NOT_ALLOWED");
  assert.equal(parserCalls, 1);
});

test("failed parsing can be retried without creating a second profile", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileParser: {
      async parse() {
        parserCalls += 1;
        if (parserCalls === 1) {
          const error = new Error("sensitive provider detail");
          error.code = "PARSER_TIMEOUT";
          throw error;
        }
        return {
          proposedProfile: exampleProfile(),
          metadata: {
            provider: "approved-test-adapter",
            model: "test-model",
            parserVersion: "1",
            schemaVersion: "1",
          },
        };
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;

  const firstAttempt = await jsonRequest(parseUrl, "POST", {});
  assert.equal(firstAttempt.status, 504);
  assert.equal(fake.profiles[0].processingStatus, "FAILED");

  const retry = await jsonRequest(parseUrl, "POST", {});
  const retryBody = await retry.json();
  assert.equal(retry.status, 200);
  assert.equal(retryBody.data.profile.processingStatus, "COMPLETED");
  assert.equal(retryBody.data.profile.attemptCount, 2);
  assert.equal(fake.profiles.length, 1);
  assert.equal(parserCalls, 2);
});

test("transient parsing failures stop after three attempts including explicit reprocess", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileParser: {
      async parse() {
        parserCalls += 1;
        const error = new Error("provider timed out");
        error.code = "PARSER_TIMEOUT";
        throw error;
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;

  const first = await jsonRequest(parseUrl, "POST", {});
  assert.equal(first.status, 504);
  const second = await jsonRequest(parseUrl, "POST", { reprocess: true });
  assert.equal(second.status, 504);
  const third = await jsonRequest(parseUrl, "POST", {});
  assert.equal(third.status, 504);

  const explicitOverLimit = await jsonRequest(parseUrl, "POST", {
    reprocess: true,
  });
  const overLimitBody = await explicitOverLimit.json();
  assert.equal(explicitOverLimit.status, 409);
  assert.equal(overLimitBody.code, "RESUME_PROFILE_RETRY_EXHAUSTED");
  assert.equal(parserCalls, 3);
  assert.equal(fake.profiles[0].attemptCount, 3);
});

test("stale processing profiles are atomically reclaimed and retried", async (t) => {
  const fake = createFakePrisma();
  const now = new Date();
  fake.profiles.push({
    id: "stale-profile-id",
    resumeId,
    processingStatus: "PROCESSING",
    reviewStatus: "NOT_STARTED",
    proposedProfile: null,
    reviewedProfile: null,
    provider: null,
    model: null,
    parserVersion: null,
    schemaVersion: null,
    attemptCount: 1,
    lastErrorCode: null,
    processingStartedAt: new Date(Date.now() - 1000),
    processedAt: null,
    reviewedAt: null,
    reviewedById: null,
    confirmedAt: null,
    confirmedById: null,
    createdAt: now,
    updatedAt: now,
  });
  let parserCalls = 0;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileProcessingTimeoutMs: 20,
    resumeProfileParser: {
      async parse() {
        parserCalls += 1;
        return {
          proposedProfile: exampleProfile(),
          metadata: {
            provider: "approved-test-adapter",
            model: "test-model",
            parserVersion: "1",
            schemaVersion: "1",
          },
        };
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;

  const response = await jsonRequest(parseUrl, "POST", {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.profile.id, "stale-profile-id");
  assert.equal(body.data.profile.attemptCount, 2);
  assert.equal(body.data.profile.processingStatus, "COMPLETED");
  assert.equal(fake.profiles.length, 1);
  assert.equal(parserCalls, 1);
});

test("concurrent parse requests share one active parser execution", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  let releaseParser;
  let signalParserStarted;
  const parserStarted = new Promise((resolve) => {
    signalParserStarted = resolve;
  });
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileProcessingTimeoutMs: 1000,
    resumeProfileParser: {
      parse() {
        parserCalls += 1;
        signalParserStarted();
        return new Promise((resolve) => {
          releaseParser = () =>
            resolve({
              proposedProfile: exampleProfile(),
              metadata: {
                provider: "approved-test-adapter",
                model: "test-model",
                parserVersion: "1",
                schemaVersion: "1",
              },
            });
        });
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;

  const firstRequest = jsonRequest(parseUrl, "POST", {});
  await parserStarted;
  const concurrentRequest = await jsonRequest(parseUrl, "POST", {});
  const concurrentBody = await concurrentRequest.json();
  assert.equal(concurrentRequest.status, 202);
  assert.equal(concurrentBody.data.profile.processingStatus, "PROCESSING");
  assert.equal(parserCalls, 1);

  releaseParser();
  const firstResponse = await firstRequest;
  const firstBody = await firstResponse.json();
  assert.equal(firstResponse.status, 200);
  assert.equal(firstBody.data.profile.processingStatus, "COMPLETED");
  assert.equal(parserCalls, 1);
});

test("processing timeout aborts and fails the profile before retrying after parser settlement", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  let abortObserved = false;
  let markParserSettled;
  const parserSettled = new Promise((resolve) => {
    markParserSettled = resolve;
  });
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileProcessingTimeoutMs: 30,
    resumeProfileParser: {
      parse({ signal }) {
        parserCalls += 1;
        if (parserCalls > 1) {
          return Promise.resolve({
            proposedProfile: exampleProfile(),
            metadata: {
              provider: "approved-test-adapter",
              model: "test-model",
              parserVersion: "1",
              schemaVersion: "1",
            },
          });
        }
        return new Promise((resolve, reject) => {
          signal.addEventListener(
            "abort",
            () => {
              abortObserved = true;
              setTimeout(() => {
                reject(new Error("cancelled"));
                markParserSettled();
              }, 0);
            },
            { once: true },
          );
        });
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;

  const timedOut = await jsonRequest(parseUrl, "POST", {});
  assert.equal(timedOut.status, 504);
  assert.equal(abortObserved, true);
  assert.equal(fake.profiles[0].processingStatus, "FAILED");
  assert.equal(fake.profiles[0].lastErrorCode, "PARSER_TIMEOUT");

  await parserSettled;
  await new Promise(setImmediate);

  assert.equal(parserCalls, 1);
  assert.equal(fake.profiles[0].processingStatus, "FAILED");
  assert.equal(fake.profiles[0].lastErrorCode, "PARSER_TIMEOUT");
  const retried = await jsonRequest(parseUrl, "POST", {});
  const retriedBody = await retried.json();
  assert.equal(retried.status, 200);
  assert.equal(retriedBody.data.profile.attemptCount, 2);
  assert.equal(retriedBody.data.profile.processingStatus, "COMPLETED");
  assert.equal(parserCalls, 2);
});

test("a timed-out unsettled parser is not duplicated and cannot overwrite the failed profile", async (t) => {
  const fake = createFakePrisma();
  let parserCalls = 0;
  let abortObserved = false;
  let releaseParser;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    resumeProfileProcessingTimeoutMs: 30,
    resumeProfileParser: {
      parse({ signal }) {
        parserCalls += 1;
        return new Promise((resolve) => {
          releaseParser = resolve;
          signal.addEventListener(
            "abort",
            () => {
              abortObserved = true;
            },
            { once: true },
          );
        });
      },
    },
  });
  const baseUrl = await startTestServer(app, t);
  const parseUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile/parse`;
  const profileUrl = `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/profile`;

  const timedOut = await jsonRequest(parseUrl, "POST", {});
  assert.equal(timedOut.status, 504);
  assert.equal(abortObserved, true);
  assert.equal(parserCalls, 1);
  assert.equal(fake.profiles[0].processingStatus, "FAILED");
  assert.equal(fake.profiles[0].lastErrorCode, "PARSER_TIMEOUT");

  const blockedRetry = await jsonRequest(parseUrl, "POST", {});
  const blockedRetryBody = await blockedRetry.json();
  assert.equal(blockedRetry.status, 409);
  assert.equal(blockedRetryBody.code, "RESUME_PROFILE_PROCESSING_ACTIVE");
  assert.equal(parserCalls, 1);

  releaseParser({
    proposedProfile: exampleProfile(),
    metadata: {
      provider: "approved-test-adapter",
      model: "test-model",
      parserVersion: "1",
      schemaVersion: "1",
    },
  });
  await new Promise(setImmediate);

  const retrieved = await jsonRequest(profileUrl, "GET");
  const retrievedBody = await retrieved.json();
  assert.equal(retrieved.status, 200);
  assert.equal(retrievedBody.data.profile.processingStatus, "FAILED");
  assert.equal(retrievedBody.data.profile.lastErrorCode, "PARSER_TIMEOUT");
  assert.equal(retrievedBody.data.profile.proposedProfile, null);
  assert.equal(retrievedBody.data.profile.provider, null);
  assert.equal(parserCalls, 1);
});
