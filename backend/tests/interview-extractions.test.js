const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");

const jwtConfig = {
  secret: "interview-extraction-tests-secret-at-least-32-bytes",
  expiresIn: "15m",
};
const candidateId = "extraction-candidate";
const assessmentId = "extraction-assessment";
const audioId = "extraction-audio";
const hrId = "extraction-hr";
const transcript = [
  "I spoke with Alex Candidate. Her email is alex@example.test.",
  'I asked, "What did you build in the React dashboard?"',
  'Alex said, "I built reusable components."',
  "I asked what attracted you to this role.",
  "She said the product aligns with her experience.",
  "Her communication was clear.",
  "I rate her 8 out of 10 because her examples were relevant.",
].join(" ");

function createGeneratedExtraction(overrides = {}) {
  return {
    candidateDetails: {
      fullName: "Alex Candidate",
      email: "alex@example.test",
      phone: null,
    },
    answers: [
      {
        assessmentQuestionId: "assessment-question-1",
        matchStatus: "MATCHED",
        questionText: "What did you build in the React dashboard?",
        answerText: "Alex said she built reusable components.",
        evidence: "I built reusable components.",
      },
      {
        assessmentQuestionId: null,
        matchStatus: "UNMATCHED",
        questionText: "What attracted you to this role?",
        answerText: "She said the product aligns with her experience.",
        evidence:
          "I asked what attracted you to this role. She said the product aligns with her experience.",
      },
    ],
    hrFeedback: {
      text: "Her communication was clear.",
      evidence: "Her communication was clear.",
    },
    overallRating: {
      score: 8,
      reason: "Her examples were relevant.",
      evidence: "I rate her 8 out of 10 because her examples were relevant.",
    },
    metadata: {
      provider: "google-gemini",
      model: "configured-test-model",
    },
    ...overrides,
  };
}

function createFakePrisma({
  role = "HR",
  transcriptionStatus = "COMPLETED",
  transcript: transcriptText = transcript,
} = {}) {
  const user = {
    id: hrId,
    name: "Extraction HR",
    email: "extraction-hr@example.test",
    role,
  };
  const candidate = {
    id: candidateId,
    fullName: "Existing Candidate",
    email: null,
    phone: null,
  };
  const assessment = {
    id: assessmentId,
    candidateId,
    hrFeedback: null,
    overallRating: null,
    ratingReason: null,
  };
  const assessmentQuestions = [
    {
      id: "assessment-question-1",
      assessmentId,
      interviewQuestionId: "prepared-question-1",
      questionText: "What did you build in the React dashboard?",
      questionAskedText: null,
      answerText: null,
      displayOrder: 2,
      status: "NOT_ASKED",
    },
  ];
  const audioNote = {
    id: audioId,
    assessmentId,
    transcriptionStatus,
    transcript: transcriptText,
  };
  const extractions = [];
  const activities = [];
  let nextExtractionId = 1;
  let nextQuestionId = 1;
  let nextActivityId = 1;

  function clone(value) {
    return value === null || value === undefined
      ? value
      : structuredClone(value);
  }

  function matches(record, where) {
    return Object.entries(where).every(([key, condition]) => {
      if (key === "status") {
        if (typeof condition === "string") {
          return record.status === condition;
        }
        return condition.in.includes(record.status);
      }
      if (key === "runId") {
        return record.runId === condition;
      }
      if (key === "confirmedAt") {
        if (condition && condition.not === null) {
          return record.confirmedAt !== null;
        }
        return record.confirmedAt === condition;
      }
      if (key === "reviewedAt") {
        return condition.not === null
          ? record.reviewedAt !== null
          : record.reviewedAt === condition;
      }
      return record[key] === condition;
    });
  }

  const prismaClient = {
    user: {
      async findUnique({ where }) {
        return where.id === user.id ? clone(user) : null;
      },
    },
    candidate: {
      async findFirst({ where }) {
        if (where.email) {
          const target = where.email.equals.toLowerCase();
          return (
            [
              candidate,
              {
                id: "other-candidate",
                email: "other@example.test",
              },
            ].find(
              (record) =>
                record.id !== where.id.not &&
                record.email &&
                record.email.toLowerCase() === target,
            ) || null
          );
        }
        return null;
      },
      async update({ where, data }) {
        assert.equal(where.id, candidateId);
        Object.assign(candidate, data);
        return clone(candidate);
      },
    },
    assessment: {
      async findFirst({ where }) {
        if (where.id !== assessmentId || where.candidateId !== candidateId) {
          return null;
        }
        return {
          ...clone(assessment),
          questions: assessmentQuestions
            .filter((question) => question.assessmentId === where.id)
            .map((question) => clone(question)),
        };
      },
      async update({ where, data }) {
        assert.equal(where.id, assessmentId);
        Object.assign(assessment, data);
        return clone(assessment);
      },
    },
    audioNote: {
      async findFirst({ where }) {
        return where.id === audioId && where.assessmentId === assessmentId
          ? clone(audioNote)
          : null;
      },
    },
    assessmentQuestion: {
      async updateMany({ where, data }) {
        const question = assessmentQuestions.find(
          (entry) =>
            entry.id === where.id && entry.assessmentId === where.assessmentId,
        );
        if (!question) {
          return { count: 0 };
        }
        Object.assign(question, data);
        return { count: 1 };
      },
      async createMany({ data }) {
        for (const entry of data) {
          assessmentQuestions.push({
            id: `custom-assessment-question-${nextQuestionId++}`,
            ...entry,
          });
        }
        return { count: data.length };
      },
    },
    interviewExtraction: {
      async findUnique({ where }) {
        const record = extractions.find((entry) =>
          where.id
            ? entry.id === where.id
            : entry.audioNoteId === where.audioNoteId,
        );
        return record ? clone(record) : null;
      },
      async create({ data }) {
        if (
          extractions.some((entry) => entry.audioNoteId === data.audioNoteId)
        ) {
          const error = new Error("Unique constraint failed");
          error.code = "P2002";
          throw error;
        }
        const now = new Date();
        const record = {
          id: `interview-extraction-${nextExtractionId++}`,
          ...data,
          proposedCandidateDetails: null,
          proposedAnswers: null,
          proposedHrFeedback: null,
          proposedOverallRating: null,
          reviewedCandidateDetails: null,
          reviewedAnswers: null,
          reviewedHrFeedback: null,
          reviewedOverallRating: null,
          provider: null,
          model: null,
          extractionStartedAt: null,
          extractedAt: null,
          errorCode: null,
          runId: null,
          reviewedAt: null,
          reviewedById: null,
          confirmedAt: null,
          confirmedById: null,
          createdAt: now,
          updatedAt: now,
        };
        extractions.push(record);
        return clone(record);
      },
      async updateMany({ where, data }) {
        const record = extractions.find((entry) => matches(entry, where));
        if (!record) {
          return { count: 0 };
        }
        Object.assign(record, data, { updatedAt: new Date() });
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
    candidate,
    assessment,
    assessmentQuestions,
    audioNote,
    extractions,
    activities,
  };
}

function tokenFor(subject = hrId) {
  return jwt.sign({}, jwtConfig.secret, { subject, expiresIn: "15m" });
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

async function createContext(t, options = {}) {
  const fake = createFakePrisma(options);
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    interviewExtractor: options.interviewExtractor || null,
    interviewExtractionTimeoutMs: options.interviewExtractionTimeoutMs,
  });
  const baseUrl = await startTestServer(app, t);
  const path = `/api/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/extraction`;

  return {
    ...fake,
    baseUrl,
    path,
    token: tokenFor(),
  };
}

function request(context, method, suffix = "", body, token = context.token) {
  const headers = {};
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return fetch(`${context.baseUrl}${context.path}${suffix}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("mocked extraction persists proposed data separately and preserves the transcript", async (t) => {
  let calls = 0;
  const context = await createContext(t, {
    interviewExtractor: {
      async extract({ transcript: suppliedTranscript, questions, signal }) {
        calls += 1;
        assert.equal(suppliedTranscript, transcript);
        assert.equal(questions[0].id, "assessment-question-1");
        assert.ok(signal instanceof AbortSignal);
        return createGeneratedExtraction();
      },
    },
  });

  const response = await request(context, "POST");
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.extraction.status, "COMPLETED");
  assert.equal(
    body.data.extraction.proposed.candidateDetails.fullName,
    "Alex Candidate",
  );
  assert.equal(
    body.data.extraction.proposed.answers[1].matchStatus,
    "UNMATCHED",
  );
  assert.equal(body.data.extraction.proposed.overallRating.score, 8);
  assert.equal(context.extractions.length, 1);
  assert.equal(context.audioNote.transcript, transcript);
  assert.equal(context.candidate.fullName, "Existing Candidate");
  assert.equal(context.assessmentQuestions[0].answerText, null);
  assert.equal(context.assessment.hrFeedback, null);
  assert.equal(
    context.activities.filter(
      (activity) => activity.eventType === "INTERVIEW_EXTRACTION_COMPLETED",
    ).length,
    1,
  );

  const repeated = await request(context, "POST");
  assert.equal(repeated.status, 200);
  assert.equal(calls, 1);
  assert.equal(context.extractions.length, 1);
  assert.equal(
    context.activities.filter(
      (activity) => activity.eventType === "INTERVIEW_EXTRACTION_COMPLETED",
    ).length,
    1,
  );

  const retrieved = await request(context, "GET");
  assert.equal(retrieved.status, 200);
  assert.equal(retrieved.headers.get("cache-control"), "private, no-store");
  assert.equal(
    retrieved.headers.get("content-type").includes("application/json"),
    true,
  );
  assert.equal(
    (await retrieved.json()).data.extraction.id,
    body.data.extraction.id,
  );
});

test("missing provider and missing transcript return safe errors without invoking extraction", async (t) => {
  const noProvider = await createContext(t);
  const unavailable = await request(noProvider, "POST");
  const unavailableBody = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(unavailableBody.code, "INTERVIEW_EXTRACTION_UNAVAILABLE");
  assert.equal(noProvider.extractions.length, 0);

  let calls = 0;
  const noTranscript = await createContext(t, {
    transcript: null,
    interviewExtractor: {
      async extract() {
        calls += 1;
        return createGeneratedExtraction();
      },
    },
  });
  const notReady = await request(noTranscript, "POST");
  assert.equal(notReady.status, 409);
  assert.equal((await notReady.json()).code, "INTERVIEW_TRANSCRIPT_NOT_READY");
  assert.equal(calls, 0);
  assert.equal(noTranscript.extractions.length, 0);
});

test("invalid AI output is rejected and recorded without changing candidate data", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction({
          answers: [
            {
              assessmentQuestionId: "not-in-this-assessment",
              matchStatus: "MATCHED",
              questionText: "Invented prepared question?",
              answerText: "Invented answer.",
              evidence: "I spoke with Alex Candidate.",
            },
          ],
        });
      },
    },
  });

  const response = await request(context, "POST");
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.code, "INTERVIEW_EXTRACTION_INVALID_OUTPUT");
  assert.equal(JSON.stringify(body).includes("Invented answer"), false);
  assert.equal(context.extractions[0].status, "FAILED");
  assert.equal(
    context.extractions[0].errorCode,
    "INTERVIEW_EXTRACTION_INVALID_OUTPUT",
  );
  assert.equal(context.candidate.fullName, "Existing Candidate");
});

test("an extracted rating must be explicitly supported by its transcript evidence", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction({
          overallRating: {
            score: 9,
            reason: "Strong examples.",
            evidence:
              "I rate her 8 out of 10 because her examples were relevant.",
          },
        });
      },
    },
  });

  const response = await request(context, "POST");
  assert.equal(response.status, 502);
  assert.equal(
    (await response.json()).code,
    "INTERVIEW_EXTRACTION_INVALID_OUTPUT",
  );
  assert.equal(context.extractions[0].status, "FAILED");
});

test("HR must review before confirmation; confirmation persists edited values and custom questions", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction();
      },
    },
  });
  await request(context, "POST");

  const earlyConfirm = await request(context, "POST", "/confirm");
  assert.equal(earlyConfirm.status, 409);
  assert.equal(
    (await earlyConfirm.json()).code,
    "INTERVIEW_EXTRACTION_REVIEW_REQUIRED",
  );
  assert.equal(context.candidate.fullName, "Existing Candidate");

  const proposed = context.extractions[0];
  // const editedAnswers = structuredClone(proposed.proposedAnswers);
  // editedAnswers[0].answerText = "HR confirmed the reusable component answer.";
  // editedAnswers[1].matchStatus = "UNCERTAIN";
  // editedAnswers[1].questionText = "What attracted the candidate to this role?";

  const editedAnswers = structuredClone(proposed.proposedAnswers);
  editedAnswers[0].answerText = "HR confirmed the reusable component answer.";
  editedAnswers[1].answerText =
    "HR confirmed the candidate's interest in the role.";
  editedAnswers[1].questionText = "What attracted the candidate to this role?";

  const review = await request(context, "PATCH", "", {
    candidateDetails: { fullName: "Alex Candidate" },
    answers: editedAnswers,
    hrFeedback: {
      text: "HR confirmed clear communication.",
      evidence: "Her communication was clear.",
    },
    overallRating: {
      score: 9,
      reason: "Relevant examples.",
      evidence: "I rate her 8 out of 10 because her examples were relevant.",
    },
  });
  const reviewedBody = await review.json();
  assert.equal(review.status, 200);
  assert.equal(
    reviewedBody.data.extraction.reviewed.answers[0].answerText,
    "HR confirmed the reusable component answer.",
  );
  assert.equal(context.candidate.fullName, "Existing Candidate");
  assert.equal(context.assessmentQuestions[0].answerText, null);

  const confirmed = await request(context, "POST", "/confirm");
  const confirmedBody = await confirmed.json();
  assert.equal(confirmed.status, 200);
  assert.ok(confirmedBody.data.extraction.confirmedAt);
  assert.equal(context.candidate.fullName, "Alex Candidate");
  assert.equal(context.candidate.email, "alex@example.test");
  assert.equal(
    context.assessmentQuestions[0].answerText,
    "HR confirmed the reusable component answer.",
  );
  assert.equal(
    context.assessmentQuestions[0].questionAskedText,
    "What did you build in the React dashboard?",
  );
  assert.equal(context.assessmentQuestions[0].status, "ASKED");
  assert.equal(
    context.assessment.hrFeedback,
    "HR confirmed clear communication.",
  );
  assert.equal(context.assessment.overallRating, 9);
  assert.equal(context.assessment.ratingReason, "Relevant examples.");
  assert.ok(
    context.activities.some(
      (activity) =>
        activity.eventType === "INTERVIEW_REVIEW_SAVED" &&
        activity.actorType === "USER",
    ),
  );
  assert.ok(
    context.activities.some(
      (activity) =>
        activity.eventType === "INTERVIEW_REVIEW_CONFIRMED" &&
        activity.actorName === "Extraction HR",
    ),
  );
  assert.ok(
    context.activities.some(
      (activity) =>
        activity.eventType === "ASSESSMENT_QUESTION_STATUS_CHANGED" &&
        activity.metadata.previousStatus === "NOT_ASKED" &&
        activity.metadata.newStatus === "ASKED",
    ),
  );

  const assessmentResponse = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}`,
    { headers: { authorization: `Bearer ${context.token}` } },
  );
  const assessmentBody = await assessmentResponse.json();
  assert.equal(assessmentResponse.status, 200);
  assert.equal(assessmentBody.data.assessment.overallRating, 9);
  assert.equal(
    assessmentBody.data.assessment.questions[0].answerText,
    "HR confirmed the reusable component answer.",
  );

  const customQuestion = context.assessmentQuestions.find(
    (question) => question.interviewQuestionId === null,
  );
  assert.ok(customQuestion);
  assert.equal(
    customQuestion.questionText,
    "What attracted the candidate to this role?",
  );
  assert.equal(
    customQuestion.answerText,
    "HR confirmed the candidate's interest in the role.",
  );
  assert.equal(customQuestion.status, "ASKED");

  await request(context, "POST", "/confirm");
  assert.equal(
    context.assessmentQuestions.filter(
      (question) => question.interviewQuestionId === null,
    ).length,
    1,
  );
  const immutable = await request(context, "PATCH", "", {});
  assert.equal(immutable.status, 409);
});

test("authorization and candidate, assessment, and audio ownership are enforced", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction();
      },
    },
  });

  assert.equal(
    (await request(context, "POST", "", undefined, null)).status,
    401,
  );
  const forbidden = await createContext(t, {
    role: "RECRUITER",
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction();
      },
    },
  });
  assert.equal((await request(forbidden, "POST")).status, 403);

  const wrongCandidate = await fetch(
    `${context.baseUrl}/api/candidates/other-candidate/assessments/${assessmentId}/audio/${audioId}/extraction`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${context.token}` },
    },
  );
  assert.equal(wrongCandidate.status, 404);
  const wrongAudio = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio/not-owned/extraction`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${context.token}` },
    },
  );
  assert.equal(wrongAudio.status, 404);
});

test("concurrent extraction requests do not start a duplicate provider call", async (t) => {
  let signalStarted;
  const providerStarted = new Promise((resolve) => {
    signalStarted = resolve;
  });
  let resolveProvider;
  let calls = 0;
  const context = await createContext(t, {
    interviewExtractor: {
      extract() {
        calls += 1;
        signalStarted();
        return new Promise((resolve) => {
          resolveProvider = resolve;
        });
      },
    },
  });

  const firstRequest = request(context, "POST");
  await providerStarted;
  const secondRequest = await request(context, "POST");
  assert.equal(secondRequest.status, 409);
  assert.equal(
    (await secondRequest.json()).code,
    "INTERVIEW_EXTRACTION_IN_PROGRESS",
  );

  resolveProvider(createGeneratedExtraction());
  const firstResponse = await firstRequest;
  assert.equal(firstResponse.status, 200);
  assert.equal(calls, 1);
});

test("timed-out extraction is fenced and cannot overwrite failure with a late result", async (t) => {
  let signalStarted;
  const providerStarted = new Promise((resolve) => {
    signalStarted = resolve;
  });
  let resolveProvider;
  let providerSignal;
  let calls = 0;
  const context = await createContext(t, {
    interviewExtractionTimeoutMs: 5,
    interviewExtractor: {
      extract({ signal }) {
        calls += 1;
        providerSignal = signal;
        signalStarted();
        return new Promise((resolve) => {
          resolveProvider = resolve;
        });
      },
    },
  });

  const firstRequest = request(context, "POST");
  await providerStarted;
  const timeoutResponse = await firstRequest;
  assert.equal(timeoutResponse.status, 504);
  assert.equal(
    (await timeoutResponse.json()).code,
    "INTERVIEW_EXTRACTION_TIMEOUT",
  );
  assert.equal(providerSignal.aborted, true);
  assert.equal(context.extractions[0].status, "FAILED");

  const duplicate = await request(context, "POST");
  assert.equal(duplicate.status, 409);
  assert.equal(calls, 1);

  resolveProvider(createGeneratedExtraction());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(context.extractions[0].status, "FAILED");
  assert.equal(context.extractions[0].proposedCandidateDetails, null);
});

test("review rejects unknown assessment question IDs and malformed request bodies", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction();
      },
    },
  });
  await request(context, "POST");
  // const answers = structuredClone(context.extractions[0].proposedAnswers);
  // answers[0].assessmentQuestionId = "question-from-another-assessment";

  // const invalidOwnership = await request(context, "PATCH", "", { answers });
  // assert.equal(invalidOwnership.status, 400);
  // assert.equal(
  //   (await invalidOwnership.json()).code,
  //   "INTERVIEW_EXTRACTION_QUESTION_MISMATCH",
  // );

  const answers = structuredClone(context.extractions[0].proposedAnswers);
  answers[0].assessmentQuestionId = "question-from-another-assessment";

  const invalidOwnership = await request(context, "PATCH", "", { answers });
  assert.equal(invalidOwnership.status, 400);
  assert.equal(
    (await invalidOwnership.json()).code,
    "INTERVIEW_EXTRACTION_MATCHING_LOCKED",
  );

  const changedStatusAnswers = structuredClone(
    context.extractions[0].proposedAnswers,
  );
  changedStatusAnswers[1].matchStatus = "UNCERTAIN";

  const changedStatus = await request(context, "PATCH", "", {
    answers: changedStatusAnswers,
  });
  assert.equal(changedStatus.status, 400);
  assert.equal(
    (await changedStatus.json()).code,
    "INTERVIEW_EXTRACTION_MATCHING_LOCKED",
  );

  const invalidBody = await request(context, "PATCH", "", {
    candidateDetails: { fullName: "Alex", unexpected: true },
  });
  assert.equal(invalidBody.status, 400);
});

test("HR may clear proposed feedback and rating without them returning on later edits", async (t) => {
  const context = await createContext(t, {
    interviewExtractor: {
      async extract() {
        return createGeneratedExtraction();
      },
    },
  });
  await request(context, "POST");

  const cleared = await request(context, "PATCH", "", {
    hrFeedback: null,
    overallRating: null,
  });
  assert.equal(cleared.status, 200);
  assert.equal(
    (await cleared.json()).data.extraction.reviewed.hrFeedback,
    null,
  );

  const laterEdit = await request(context, "PATCH", "", {
    candidateDetails: { fullName: "Alex Candidate" },
  });
  const laterBody = await laterEdit.json();
  assert.equal(laterEdit.status, 200);
  assert.equal(laterBody.data.extraction.reviewed.hrFeedback, null);
  assert.equal(laterBody.data.extraction.reviewed.overallRating, null);
});
