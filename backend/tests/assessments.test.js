const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");

const jwtConfig = {
  secret: "assessment-tests-secret-at-least-32-bytes",
  expiresIn: "15m"
};
const candidateId = "assessment-test-candidate";
const questionSetId = "assessment-test-question-set";
const hrId = "assessment-test-hr";

function createFakePrisma({ role = "HR" } = {}) {
  const candidate = { id: candidateId };
  const user = { id: hrId, name: "Assessment HR", email: "hr@example.test", role };
  const questionSet = {
    id: questionSetId,
    candidateId,
    questions: [
      {
        id: "selected-question-1",
        questionText: "How would you approach this role?",
        keyPointsToListenFor: [
          "A relevant example",
          "A clear explanation of the approach"
        ],
        displayOrder: 0,
        selected: true
      },
      {
        id: "unselected-question",
        questionText: "This question was not selected.",
        displayOrder: 1,
        selected: false
      },
      {
        id: "selected-question-2",
        questionText: "Describe your approach to the role requirements.",
        keyPointsToListenFor: [
          "A relevant requirement",
          "How the candidate would address it"
        ],
        displayOrder: 2,
        selected: true
      }
    ]
  };
  const assessments = [];
  const assessmentQuestions = [];
  let nextAssessmentId = 1;
  let nextQuestionId = 1;
  const activities = [];
  let nextActivityId = 1;

  function getAssessmentView(assessment) {
    return {
      ...assessment,
      questions: assessmentQuestions
        .filter((question) => question.assessmentId === assessment.id)
        .sort((left, right) => left.displayOrder - right.displayOrder)
        .map((question) => ({ ...question }))
    };
  }

  const prismaClient = {
    user: {
      async findUnique({ where }) {
        return where.id === user.id ? user : null;
      }
    },
    candidate: {
      async findUnique({ where }) {
        return where.id === candidate.id ? candidate : null;
      }
    },
    interviewQuestionSet: {
      async findFirst({ where, select }) {
        if (where.id !== questionSet.id || where.candidateId !== questionSet.candidateId) {
          return null;
        }
        const selected = questionSet.questions.filter(
          (question) => question.selected === select.questions.where.selected
        );
        return {
          id: questionSet.id,
          questions: selected.map(({
            id,
            questionText,
            keyPointsToListenFor,
            displayOrder
          }) => ({
            id,
            questionText,
            keyPointsToListenFor,
            displayOrder
          }))
        };
      }
    },
    assessment: {
      async create({ data }) {
        const now = new Date();
        const assessment = {
          id: `assessment-${nextAssessmentId++}`,
          candidateId: data.candidateId,
          questionSetId: data.questionSetId,
          createdById: data.createdById,
          hrFeedback: null,
          overallRating: null,
          ratingReason: null,
          createdAt: now,
          updatedAt: now
        };
        assessments.push(assessment);
        for (const question of data.questions.create) {
          assessmentQuestions.push({
            id: `assessment-question-${nextQuestionId++}`,
            assessmentId: assessment.id,
            interviewQuestionId: question.interviewQuestionId,
            questionText: question.questionText,
            keyPointsToListenFor: question.keyPointsToListenFor,
            questionAskedText: null,
            answerText: null,
            displayOrder: question.displayOrder,
            status: "NOT_ASKED",
            createdAt: now,
            updatedAt: now
          });
        }
        return getAssessmentView(assessment);
      },
      async findMany({ where }) {
        return assessments
          .filter((assessment) => assessment.candidateId === where.candidateId)
          .sort((left, right) => right.createdAt - left.createdAt)
          .map(getAssessmentView);
      },
      async findFirst({ where }) {
        const assessment = assessments.find(
          (entry) => entry.id === where.id && entry.candidateId === where.candidateId
        );
        return assessment ? getAssessmentView(assessment) : null;
      }
    },
    assessmentQuestion: {
      async updateMany({ where, data }) {
        const question = assessmentQuestions.find(
          (entry) => entry.id === where.id && entry.assessmentId === where.assessmentId
        );
        if (!question) {
          return { count: 0 };
        }
        Object.assign(question, data, { updatedAt: new Date() });
        return { count: 1 };
      },
      async findFirst({ where }) {
        const question = assessmentQuestions.find(
          (entry) => entry.id === where.id && entry.assessmentId === where.assessmentId
        );
        return question ? { ...question } : null;
      }
    },
    candidateActivity: {
      async create({ data }) {
        const activity = {
          id: `activity-${nextActivityId++}`,
          createdAt: new Date(),
          ...data
        };
        activities.push(activity);
        return activity;
      }
    },
    async $transaction(callback) {
      return callback(prismaClient);
    }
  };

  return {
    prismaClient,
    assessments,
    assessmentQuestions,
    questionSet,
    activities
  };
}

function tokenFor(subject = hrId) {
  return jwt.sign({}, jwtConfig.secret, { subject, expiresIn: "15m" });
}

async function startTestServer(app, t) {
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

function createAppFor(fake, role = "HR") {
  fake.prismaClient.user.findUnique = async ({ where }) =>
    where.id === hrId
      ? { id: hrId, name: "Assessment HR", email: "hr@example.test", role }
      : null;
  return createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig
  });
}

function jsonRequest(url, method, body, token = tokenFor()) {
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return fetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

test("assessment creation snapshots only selected questions and preserves multiple assessments", async (t) => {
  const fake = createFakePrisma();
  const baseUrl = await startTestServer(createAppFor(fake), t);
  const url = `${baseUrl}/api/candidates/${candidateId}/assessments`;

  const firstResponse = await jsonRequest(url, "POST", { questionSetId });
  const firstBody = await firstResponse.json();
  assert.equal(firstResponse.status, 201);
  assert.equal(firstBody.data.assessment.candidateId, candidateId);
  assert.equal(firstBody.data.assessment.questionSetId, questionSetId);
  assert.equal(firstBody.data.assessment.createdById, hrId);
  assert.deepEqual(
    firstBody.data.assessment.questions.map((question) => ({
      interviewQuestionId: question.interviewQuestionId,
      questionText: question.questionText,
      keyPointsToListenFor: question.keyPointsToListenFor,
      questionAskedText: null,
      answerText: null,
      displayOrder: question.displayOrder,
      status: question.status
    })),
    [
      {
        interviewQuestionId: "selected-question-1",
        questionText: "How would you approach this role?",
        keyPointsToListenFor: [
          "A relevant example",
          "A clear explanation of the approach"
        ],
        questionAskedText: null,
        answerText: null,
        displayOrder: 0,
        status: "NOT_ASKED"
      },
      {
        interviewQuestionId: "selected-question-2",
        questionText: "Describe your approach to the role requirements.",
        keyPointsToListenFor: [
          "A relevant requirement",
          "How the candidate would address it"
        ],
        questionAskedText: null,
        answerText: null,
        displayOrder: 2,
        status: "NOT_ASKED"
      }
    ]
  );

  const secondResponse = await jsonRequest(url, "POST", { questionSetId });
  assert.equal(secondResponse.status, 201);
  assert.equal(fake.assessments.length, 2);
  assert.notEqual(fake.assessments[0].id, fake.assessments[1].id);
  assert.equal(fake.assessmentQuestions.length, 4);
  assert.equal(
    fake.activities.filter((activity) =>
      activity.eventType === "ASSESSMENT_CREATED"
    ).length,
    2
  );
});

test("assessment history retrieval and question status updates work", async (t) => {
  const fake = createFakePrisma();
  const baseUrl = await startTestServer(createAppFor(fake), t);
  const collectionUrl = `${baseUrl}/api/candidates/${candidateId}/assessments`;
  const createdResponse = await jsonRequest(collectionUrl, "POST", { questionSetId });
  const created = (await createdResponse.json()).data.assessment;
  const assessmentId = created.id;
  const assessmentQuestionId = created.questions[0].id;
  const originalQuestionText = created.questions[0].questionText;
  fake.questionSet.questions[0].questionText = "Later edit to the source question.";

  for (const status of ["ASKED", "SKIPPED", "NOT_APPLICABLE"]) {
    const response = await jsonRequest(
      `${collectionUrl}/${assessmentId}/questions/${assessmentQuestionId}/status`,
      "PATCH",
      { status }
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data.question.status, status);
  }
  assert.equal(
    fake.activities.filter((activity) =>
      activity.eventType === "ASSESSMENT_QUESTION_STATUS_CHANGED"
    ).length,
    3
  );

  const listResponse = await jsonRequest(collectionUrl, "GET");
  const listBody = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.equal(listBody.data.assessments.length, 1);
  assert.equal(
    listBody.data.assessments[0].questions[0].status,
    "NOT_APPLICABLE"
  );
  assert.equal(
    listBody.data.assessments[0].questions[0].questionText,
    originalQuestionText
  );

  const getResponse = await jsonRequest(`${collectionUrl}/${assessmentId}`, "GET");
  const getBody = await getResponse.json();
  assert.equal(getResponse.status, 200);
  assert.equal(getBody.data.assessment.id, assessmentId);
  assert.equal(
    getBody.data.assessment.questions[0].status,
    "NOT_APPLICABLE"
  );
});

test("assessment endpoints validate input and enforce ownership", async (t) => {
  const fake = createFakePrisma();
  const baseUrl = await startTestServer(createAppFor(fake), t);
  const url = `${baseUrl}/api/candidates/${candidateId}/assessments`;

  const invalidBody = await jsonRequest(url, "POST", {});
  assert.equal(invalidBody.status, 400);

  const missingSet = await jsonRequest(url, "POST", {
    questionSetId: "missing-question-set"
  });
  assert.equal(missingSet.status, 404);

  const createdResponse = await jsonRequest(url, "POST", { questionSetId });
  const assessment = (await createdResponse.json()).data.assessment;
  const questionId = assessment.questions[0].id;

  const invalidStatus = await jsonRequest(
    `${url}/${assessment.id}/questions/${questionId}/status`,
    "PATCH",
    { status: "NOT_ASKED" }
  );
  assert.equal(invalidStatus.status, 400);

  const foreignAssessment = await jsonRequest(
    `${baseUrl}/api/candidates/other-candidate/assessments/${assessment.id}`,
    "GET"
  );
  assert.equal(foreignAssessment.status, 404);

  const foreignQuestion = await jsonRequest(
    `${url}/${assessment.id}/questions/not-in-assessment/status`,
    "PATCH",
    { status: "ASKED" }
  );
  assert.equal(foreignQuestion.status, 404);

  const wrongCandidate = await jsonRequest(
    `${baseUrl}/api/candidates/other-candidate/assessments`,
    "POST",
    { questionSetId }
  );
  assert.equal(wrongCandidate.status, 404);
});

test("assessment endpoints require ADMIN or HR authentication", async (t) => {
  const fake = createFakePrisma();
  const baseUrl = await startTestServer(createAppFor(fake), t);
  const url = `${baseUrl}/api/candidates/${candidateId}/assessments`;

  const unauthenticated = await fetch(url);
  assert.equal(unauthenticated.status, 401);

  const nonHrFake = createFakePrisma();
  const nonHrBaseUrl = await startTestServer(
    createAppFor(nonHrFake, "RECRUITER"),
    t
  );
  const forbidden = await jsonRequest(
    `${nonHrBaseUrl}/api/candidates/${candidateId}/assessments`,
    "GET"
  );
  assert.equal(forbidden.status, 403);
});
