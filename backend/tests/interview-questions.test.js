const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");

const jwtConfig = {
  secret: "interview-question-tests-secret-at-least-32-bytes",
  expiresIn: "15m"
};
const candidateId = "question-test-candidate";
const resumeId = "question-test-resume";
const resumeProfileId = "question-test-profile";
const hrId = "question-test-hr";

function confirmedProfile() {
  return {
    professionalSummary: "Built reporting systems for internal teams.",
    currentRole: { title: "Software Engineer", company: "Example Systems" },
    totalExperienceYears: 5,
    skills: ["JavaScript", "PostgreSQL"],
    employmentHistory: [
      {
        title: "Software Engineer",
        company: "Example Systems",
        startDate: "2021",
        endDate: null,
        isCurrent: true,
        summary: "Built reporting systems."
      }
    ],
    education: [],
    projects: [
      {
        name: "Reporting Dashboard",
        description: "Built an internal dashboard.",
        technologies: ["React"]
      }
    ],
    achievements: [],
    certifications: []
  };
}

const questionFixtures = [
    {
      questionText: "How did you use PostgreSQL in your work?",
      keyPointsToListenFor: [
        "A specific project where PostgreSQL was used",
        "What the candidate personally contributed"
      ],
      category: "TECHNICAL_FUNCTIONAL_SKILLS",
      rationale: "PostgreSQL appears in the confirmed resume profile.",
      sourceType: "RESUME",
      sourceEvidence: "PostgreSQL"
    },
    {
      questionText: "What did you build for the Reporting Dashboard?",
      keyPointsToListenFor: [
        "The candidate's individual contribution",
        "How the project was used"
      ],
      category: "PROJECT_DEPTH",
      rationale: "The confirmed profile includes this project.",
      sourceType: "RESUME",
      sourceEvidence: "Reporting Dashboard"
    },
    {
      questionText: "How have you applied React in your projects?",
      keyPointsToListenFor: [
        "A concrete use of React",
        "The result or responsibility involved"
      ],
      category: "TECHNICAL_FUNCTIONAL_SKILLS",
      rationale: "React is listed in the confirmed project technologies.",
      sourceType: "RESUME",
      sourceEvidence: "React"
    },
    {
      questionText: "What would you prioritize as a Senior Backend Engineer?",
      keyPointsToListenFor: [
        "How the candidate interprets the position",
        "A relevant example from their background"
      ],
      category: "ROLE_FIT",
      rationale: "The job title defines the target position.",
      sourceType: "ROLE",
      sourceEvidence: "Senior Backend Engineer"
    },
    {
      questionText: "How would you design resilient APIs?",
      keyPointsToListenFor: [
        "How reliability risks would be identified",
        "How the candidate would check that the API behaves as expected"
      ],
      category: "ROLE_FIT",
      rationale: "The role description asks for resilient APIs.",
      sourceType: "ROLE",
      sourceEvidence: "Design resilient APIs"
    },
    {
      questionText: "How does your JavaScript experience shape your approach to the role?",
      keyPointsToListenFor: [
        "A specific JavaScript example",
        "How that experience relates to the position"
      ],
      category: "EXPERIENCE",
      rationale: "JavaScript appears in the confirmed resume profile.",
      sourceType: "RESUME",
      sourceEvidence: "JavaScript"
    },
    {
      questionText: "How would you apply the PostgreSQL requirement in a practical task?",
      keyPointsToListenFor: [
        "A relevant database practice",
        "How the practice supports the stated requirement"
      ],
      category: "TECHNICAL_FUNCTIONAL_SKILLS",
      rationale: "PostgreSQL is named in the role requirements.",
      sourceType: "ROLE",
      sourceEvidence: "Experience with PostgreSQL"
    },
    {
      questionText: "How does your Software Engineer experience prepare you for this role?",
      keyPointsToListenFor: [
        "A relevant example from that role",
        "How the example transfers to the target position"
      ],
      category: "EXPERIENCE",
      rationale: "The confirmed profile includes this current role.",
      sourceType: "RESUME",
      sourceEvidence: "Software Engineer"
    }
  ];

function generatedQuestions(count = 5) {
  const questions = count > questionFixtures.length
    ? [
      ...questionFixtures,
      {
        ...questionFixtures[0],
        questionText: "What additional detail can you share about your PostgreSQL experience?"
      }
    ]
    : questionFixtures;
  return questions.slice(0, count);
}

function matches(value, condition) {
  if (condition && typeof condition === "object" && "not" in condition) {
    return value !== condition.not;
  }
  return value === condition;
}

function createFakePrisma({
  role = "HR",
  reviewStatus = "CONFIRMED"
} = {}) {
  const user = { id: hrId, name: "Question HR", email: "hr@example.test", role };
  const candidate = { id: candidateId };
  const profile = {
    id: resumeProfileId,
    reviewStatus,
    reviewedProfile: confirmedProfile(),
    proposedProfile: { ...confirmedProfile(), skills: ["Unreviewed Skill"] }
  };
  const resume = {
    id: resumeId,
    candidateId,
    profile
  };
  const questionSets = [];
  const questions = [];
  let nextSetId = 1;
  let nextQuestionId = 1;
  const activities = [];
  let nextActivityId = 1;

  function questionView(question) {
    return { ...question };
  }

  function setView(questionSet) {
    return {
      ...questionSet,
      questions: questions
        .filter((question) => question.questionSetId === questionSet.id)
        .sort((left, right) => left.displayOrder - right.displayOrder)
        .map(questionView)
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
    resume: {
      async findFirst({ where }) {
        return where.id === resume.id && where.candidateId === resume.candidateId
          ? resume
          : null;
      }
    },
    interviewQuestionSet: {
      async create({ data }) {
        const now = new Date();
        const questionSet = {
          id: `question-set-${nextSetId++}`,
          candidateId: data.candidateId,
          resumeProfileId: data.resumeProfileId,
          jobTitle: data.jobTitle,
          department: data.department,
          jobDescription: data.jobDescription,
          roleRequirements: data.roleRequirements,
          provider: data.provider,
          model: data.model,
          generatorVersion: data.generatorVersion,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now
        };
        questionSets.push(questionSet);
        for (const [displayOrder, question] of data.questions.create.entries()) {
          questions.push({
            id: `question-${nextQuestionId++}`,
            questionSetId: questionSet.id,
            generatedQuestionText: question.generatedQuestionText,
            questionText: question.questionText,
            keyPointsToListenFor: question.keyPointsToListenFor || [],
            category: question.category,
            rationale: question.rationale,
            sourceType: question.sourceType,
            sourceEvidence: question.sourceEvidence,
            displayOrder,
            selected: false,
            createdById: null,
            editedAt: null,
            editedById: null,
            createdAt: now,
            updatedAt: now
          });
        }
        return setView(questionSet);
      },
      async findFirst({ where }) {
        const questionSet = questionSets.find((entry) =>
          entry.id === where.id && entry.candidateId === where.candidateId
        );
        return questionSet ? setView(questionSet) : null;
      },
      async findMany({ where }) {
        return questionSets
          .filter((entry) => entry.candidateId === where.candidateId)
          .sort((left, right) => right.createdAt - left.createdAt)
          .map(setView);
      }
    },
    interviewQuestion: {
      async findFirst({ where, orderBy }) {
        const matchesWhere = (question) =>
          Object.entries(where).every(([key, condition]) =>
            matches(question[key], condition)
          );
        const found = questions.filter(matchesWhere);
        if (orderBy && orderBy.displayOrder === "desc") {
          found.sort((left, right) => right.displayOrder - left.displayOrder);
        }
        return found.length ? questionView(found[0]) : null;
      },
      async findMany({ where }) {
        return questions
          .filter((question) => question.questionSetId === where.questionSetId)
          .map(({ id, displayOrder }) => ({ id, displayOrder }));
      },
      async create({ data }) {
        const now = new Date();
        const question = {
          id: `question-${nextQuestionId++}`,
          ...data,
          keyPointsToListenFor: data.keyPointsToListenFor || [],
          selected: false,
          editedAt: null,
          editedById: null,
          createdAt: now,
          updatedAt: now
        };
        questions.push(question);
        return questionView(question);
      },
      async updateMany({ where, data }) {
        const question = questions.find((entry) =>
          Object.entries(where).every(([key, condition]) =>
            matches(entry[key], condition)
          )
        );
        if (!question) {
          return { count: 0 };
        }
        const updates = { ...data };
        if (updates.displayOrder && updates.displayOrder.increment) {
          updates.displayOrder = question.displayOrder
            + updates.displayOrder.increment;
        }
        Object.assign(question, updates, { updatedAt: new Date() });
        return { count: 1 };
      },
      async deleteMany({ where }) {
        const index = questions.findIndex((entry) =>
          entry.id === where.id && entry.questionSetId === where.questionSetId
        );
        if (index < 0) {
          return { count: 0 };
        }
        questions.splice(index, 1);
        return { count: 1 };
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
    candidate,
    profile,
    questionSets,
    questions,
    activities,
    resume
  };
}

async function startTestServer(app, t) {
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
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
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

function createAppFor(fake, questionGenerator, role = "HR") {
  fake.prismaClient.user.findUnique = async ({ where }) =>
    where.id === hrId ? { id: hrId, name: "Question HR", email: "hr@example.test", role } : null;
  return createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    interviewQuestionGenerator: questionGenerator,
    interviewQuestionGenerationTimeoutMs: 1000
  });
}

test("generation uses only the confirmed profile and persists multiple question sets", async (t) => {
  const fake = createFakePrisma();
  const calls = [];
  const generator = {
    async generate(input) {
      calls.push(input);
      return {
        questions: generatedQuestions(),
        metadata: {
          provider: "Google Gemini",
          model: "test-model",
          generatorVersion: "test-v1"
        }
      };
    }
  };
  const app = createAppFor(fake, generator);
  const baseUrl = await startTestServer(app, t);
  const generateUrl =
    `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`;
  const request = {
    jobTitle: "Senior Backend Engineer",
    department: "Platform",
    jobDescription: "Design resilient APIs",
    roleRequirements: "Experience with PostgreSQL"
  };

  const firstResponse = await jsonRequest(generateUrl, "POST", request);
  const firstBody = await firstResponse.json();
  assert.equal(firstResponse.status, 201);
  assert.equal(firstBody.data.questionSet.questions.length, 5);
  assert.equal(firstBody.data.questionSet.resumeProfileId, resumeProfileId);
  assert.equal(firstBody.data.questionSet.questions[0].sourceType, "RESUME");
  assert.equal(firstBody.data.questionSet.questions[0].displayOrder, 0);
  assert.equal(firstBody.data.questionSet.questions[3].sourceType, "ROLE");
  assert.equal(firstBody.data.questionSet.questions[3].displayOrder, 3);
  assert.deepEqual(
    firstBody.data.questionSet.questions[0].keyPointsToListenFor,
    questionFixtures[0].keyPointsToListenFor
  );
  assert.deepEqual(calls[0].confirmedProfile, fake.profile.reviewedProfile);
  assert.equal(calls[0].confirmedProfile.skills.includes("Unreviewed Skill"), false);
  assert.deepEqual(calls[0].roleContext, request);
  assert.equal("candidateId" in calls[0], false);
  assert.equal("resumeId" in calls[0], false);
  assert.equal(fake.questionSets.length, 1);
  assert.equal(fake.activities[0].eventType, "QUESTION_SET_GENERATED");

  const secondAndThirdResponses = await Promise.all([
    jsonRequest(generateUrl, "POST", request),
    jsonRequest(generateUrl, "POST", request)
  ]);
  assert.deepEqual(
    secondAndThirdResponses.map((response) => response.status),
    [201, 201]
  );
  assert.equal(fake.questionSets.length, 3);

  const listResponse = await fetch(
    `${baseUrl}/api/candidates/${candidateId}/question-sets`,
    { headers: { authorization: `Bearer ${tokenFor()}` } }
  );
  const listBody = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.equal(listBody.data.questionSets.length, 3);
  assert.equal(
    fake.activities.filter((activity) =>
      activity.eventType === "QUESTION_SET_GENERATED"
    ).length,
    3
  );
});

test("generation requires a confirmed profile and valid role input", async (t) => {
  const fake = createFakePrisma({ reviewStatus: "IN_REVIEW" });
  let generatorCalls = 0;
  const app = createAppFor(fake, {
    async generate() {
      generatorCalls += 1;
      return { questions: generatedQuestions(), metadata: {} };
    }
  });
  const baseUrl = await startTestServer(app, t);
  const generateUrl =
    `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`;

  const invalidRole = await jsonRequest(generateUrl, "POST", {});
  assert.equal(invalidRole.status, 400);
  const unconfirmed = await jsonRequest(generateUrl, "POST", {
    jobTitle: "Engineer"
  });
  const unconfirmedBody = await unconfirmed.json();
  assert.equal(unconfirmed.status, 409);
  assert.equal(unconfirmedBody.code, "RESUME_PROFILE_NOT_CONFIRMED");
  assert.equal(generatorCalls, 0);
  assert.equal(fake.questionSets.length, 0);
});

test("generation accepts 5 through 8 grounded questions and rejects counts outside that range", async (t) => {
  for (const count of [5, 6, 7, 8]) {
    const fake = createFakePrisma();
    const app = createAppFor(fake, {
      async generate() {
        return {
          questions: generatedQuestions(count),
          metadata: {
            provider: "Google Gemini",
            model: "test-model",
            generatorVersion: "test-v2"
          }
        };
      }
    });
    const baseUrl = await startTestServer(app, t);
    const response = await jsonRequest(
      `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`,
      "POST",
      {
        jobTitle: "Senior Backend Engineer",
        jobDescription: "Design resilient APIs",
        roleRequirements: "Experience with PostgreSQL"
      }
    );
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.data.questionSet.questions.length, count);
    assert.ok(body.data.questionSet.questions.some(
      (question) => question.sourceType === "RESUME"
    ));
    assert.ok(body.data.questionSet.questions.some(
      (question) => question.sourceType === "ROLE"
        && question.sourceEvidence === "Senior Backend Engineer"
    ));
    assert.ok(body.data.questionSet.questions.some(
      (question) => question.sourceType === "ROLE"
        && question.sourceEvidence === "Design resilient APIs"
    ));
    assert.deepEqual(
      body.data.questionSet.questions[0].keyPointsToListenFor,
      questionFixtures[0].keyPointsToListenFor
    );
    assert.equal(fake.questions.length, count);
  }

  for (const count of [4, 9]) {
    const fake = createFakePrisma();
    const app = createAppFor(fake, {
      async generate() {
        return {
          questions: generatedQuestions(count),
          metadata: {
            provider: "Google Gemini",
            model: "test-model",
            generatorVersion: "test-v2"
          }
        };
      }
    });
    const baseUrl = await startTestServer(app, t);
    const response = await jsonRequest(
      `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`,
      "POST",
      {
        jobTitle: "Senior Backend Engineer",
        jobDescription: "Design resilient APIs",
        roleRequirements: "Experience with PostgreSQL"
      }
    );
    const body = await response.json();

    assert.equal(response.status, 502);
    assert.equal(body.code, "QUESTION_GENERATION_INVALID_OUTPUT");
    assert.equal(fake.questionSets.length, 0);
  }
});

test("provider failures and unsupported evidence do not persist question sets", async (t) => {
  const fake = createFakePrisma();
  let generatorOutput = null;
  const app = createAppFor(fake, {
    async generate() {
      if (generatorOutput instanceof Error) {
        throw generatorOutput;
      }
      return generatorOutput;
    }
  });
  const baseUrl = await startTestServer(app, t);
  const generateUrl =
    `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`;
  const request = { jobTitle: "Engineer" };

  const providerError = new Error("sensitive provider detail");
  providerError.code = "PARSER_UNAVAILABLE";
  generatorOutput = providerError;
  const unavailable = await jsonRequest(generateUrl, "POST", request);
  const unavailableBody = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(unavailableBody.code, "QUESTION_GENERATION_UNAVAILABLE");
  assert.equal(unavailableBody.message.includes("sensitive"), false);
  assert.equal(fake.questionSets.length, 0);

  generatorOutput = {
    questions: generatedQuestions().map((question, index) => index === 0
      ? { ...question, sourceEvidence: "Unsupported made-up evidence" }
      : question),
    metadata: {
      provider: "Google Gemini",
      model: "test-model",
      generatorVersion: "test-v1"
    }
  };
  const invalidOutput = await jsonRequest(generateUrl, "POST", request);
  const invalidBody = await invalidOutput.json();
  assert.equal(invalidOutput.status, 502);
  assert.equal(invalidBody.code, "QUESTION_GENERATION_INVALID_OUTPUT");
  assert.equal(fake.questionSets.length, 0);

  generatorOutput = {
    questions: generatedQuestions().map((question, index) => {
      if (index !== 0) {
        return question;
      }
      const { keyPointsToListenFor, ...questionWithoutKeyPoints } = question;
      return questionWithoutKeyPoints;
    }),
    metadata: {
      provider: "Google Gemini",
      model: "test-model",
      generatorVersion: "test-v2"
    }
  };
  const missingKeyPoints = await jsonRequest(generateUrl, "POST", request);
  const missingKeyPointsBody = await missingKeyPoints.json();
  assert.equal(missingKeyPoints.status, 502);
  assert.equal(missingKeyPointsBody.code, "QUESTION_GENERATION_INVALID_OUTPUT");
  assert.equal(fake.questionSets.length, 0);
});

test("HR can add, edit, select, deselect, reorder, and delete owned questions", async (t) => {
  const fake = createFakePrisma();
  const app = createAppFor(fake, {
    async generate() {
      return {
        questions: generatedQuestions(),
        metadata: {
          provider: "Google Gemini",
          model: "test-model",
          generatorVersion: "test-v1"
        }
      };
    }
  });
  const baseUrl = await startTestServer(app, t);
  const generateUrl =
    `${baseUrl}/api/candidates/${candidateId}/resumes/${resumeId}/question-sets/generate`;
  const generated = await jsonRequest(generateUrl, "POST", {
    jobTitle: "Senior Backend Engineer",
    jobDescription: "Design resilient APIs"
  });
  const questionSetId = (await generated.json()).data.questionSet.id;
  const setUrl =
    `${baseUrl}/api/candidates/${candidateId}/question-sets/${questionSetId}`;
  const firstId = fake.questions[0].id;
  const secondId = fake.questions[1].id;

  const added = await jsonRequest(`${setUrl}/questions`, "POST", {
    questionText: "What would you clarify about this role?",
    category: "CLARIFICATION",
    rationale: "Added by HR for the call."
  });
  const addedBody = await added.json();
  assert.equal(added.status, 201);
  assert.equal(addedBody.data.question.sourceType, "MANUAL");
  assert.equal(addedBody.data.question.displayOrder, 5);
  const manualId = addedBody.data.question.id;

  const edited = await jsonRequest(
    `${setUrl}/questions/${firstId}`,
    "PATCH",
    { questionText: "Describe your PostgreSQL experience." }
  );
  const editedBody = await edited.json();
  assert.equal(edited.status, 200);
  assert.equal(editedBody.data.question.questionText, "Describe your PostgreSQL experience.");
  assert.equal(editedBody.data.question.generatedQuestionText, generatedQuestions()[0].questionText);
  assert.deepEqual(
    editedBody.data.question.keyPointsToListenFor,
    questionFixtures[0].keyPointsToListenFor
  );
  assert.ok(editedBody.data.question.editedAt);
  assert.equal(editedBody.data.question.editedById, hrId);

  const selected = await jsonRequest(
    `${setUrl}/questions/${firstId}/selection`,
    "PATCH",
    { selected: true }
  );
  assert.equal((await selected.json()).data.question.selected, true);
  const deselected = await jsonRequest(
    `${setUrl}/questions/${firstId}/selection`,
    "PATCH",
    { selected: false }
  );
  assert.equal((await deselected.json()).data.question.selected, false);

  const reorderedIds = [
    manualId,
    ...fake.questions
      .filter((question) => question.id !== firstId && question.id !== manualId)
      .map((question) => question.id),
    firstId
  ];
  const reordered = await jsonRequest(`${setUrl}/reorder`, "PATCH", {
    questionIds: reorderedIds
  });
  const reorderedBody = await reordered.json();
  assert.equal(reordered.status, 200);
  assert.deepEqual(
    reorderedBody.data.questionSet.questions.map((question) => question.id),
    reorderedIds
  );

  const invalidOrder = await jsonRequest(`${setUrl}/reorder`, "PATCH", {
    questionIds: [manualId, manualId, firstId]
  });
  assert.equal(invalidOrder.status, 400);

  const deleted = await jsonRequest(
    `${setUrl}/questions/${secondId}`,
    "DELETE"
  );
  assert.equal(deleted.status, 200);
  assert.equal(fake.questions.some((question) => question.id === secondId), false);
  assert.ok(fake.activities.some((activity) =>
    activity.eventType === "QUESTION_SET_UPDATED"
  ));
  assert.ok(fake.activities.some((activity) =>
    activity.eventType === "SCREENING_QUESTION_DELETED"
  ));

  const foreignSet = await fetch(
    `${baseUrl}/api/candidates/other-candidate/question-sets/${questionSetId}`,
    { headers: { authorization: `Bearer ${tokenFor()}` } }
  );
  assert.equal(foreignSet.status, 404);
  const foreignQuestion = await jsonRequest(
    `${setUrl}/questions/not-in-this-question-set`,
    "PATCH",
    { questionText: "Ownership check" }
  );
  assert.equal(foreignQuestion.status, 404);
});

test("question APIs require HR/Admin authorization and validate request ownership", async (t) => {
  const fake = createFakePrisma();
  const app = createAppFor(fake, {
    async generate() {
      return { questions: generatedQuestions(), metadata: {} };
    }
  });
  const baseUrl = await startTestServer(app, t);
  const listUrl = `${baseUrl}/api/candidates/${candidateId}/question-sets`;

  const unauthenticated = await fetch(listUrl);
  assert.equal(unauthenticated.status, 401);

  const nonHrFake = createFakePrisma();
  const nonHrApp = createAppFor(nonHrFake, null, "RECRUITER");
  const nonHrBaseUrl = await startTestServer(nonHrApp, t);
  const forbidden = await fetch(
    `${nonHrBaseUrl}/api/candidates/${candidateId}/question-sets`,
    { headers: { authorization: `Bearer ${tokenFor()}` } }
  );
  assert.equal(forbidden.status, 403);
});
