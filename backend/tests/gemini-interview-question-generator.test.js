const assert = require("node:assert/strict");
const test = require("node:test");
const createGeminiInterviewQuestionGenerator =
  require("../src/services/parsing/gemini-interview-question-generator");

const questionOutput = {
  questions: [
    {
      questionText: "How have you used JavaScript in your work?",
      keyPointsToListenFor: [
        "A specific project or responsibility",
        "How JavaScript supported the work"
      ],
      category: "TECHNICAL_FUNCTIONAL_SKILLS",
      rationale: "The role needs JavaScript and the resume lists it as a skill.",
      sourceType: "RESUME",
      sourceEvidence: "JavaScript"
    },
    {
      questionText: "What did you build with React?",
      keyPointsToListenFor: [
        "The candidate's own contribution",
        "How the result was used"
      ],
      category: "PROJECT_DEPTH",
      rationale: "The resume confirms React experience.",
      sourceType: "RESUME",
      sourceEvidence: "React"
    },
    {
      questionText: "How did you approach a difficult technical problem?",
      keyPointsToListenFor: [
        "How the problem was identified",
        "Why the chosen solution was appropriate"
      ],
      category: "PROBLEM_SOLVING",
      rationale: "The resume describes technical work.",
      sourceType: "RESUME",
      sourceEvidence: "JavaScript"
    },
    {
      questionText: "What interests you about the Engineer position?",
      keyPointsToListenFor: [
        "Connection to the stated position",
        "A relevant example from the candidate's experience"
      ],
      category: "ROLE_FIT",
      rationale: "The job title provides role context.",
      sourceType: "ROLE",
      sourceEvidence: "Engineer"
    },
    {
      questionText: "How would you approach the responsibilities described for this role?",
      keyPointsToListenFor: [
        "A practical first step",
        "How success would be assessed"
      ],
      category: "ROLE_FIT",
      rationale: "The job description states role responsibilities.",
      sourceType: "ROLE",
      sourceEvidence: "role responsibilities"
    }
  ]
};

test("Gemini question generator sends confirmed profile and role context as structured input", async () => {
  let request;
  let requestOptions;
  const generator = createGeminiInterviewQuestionGenerator({
    apiKey: "",
    model: "configured-test-model",
    client: {
      interactions: {
        async create(params, options) {
          request = params;
          requestOptions = options;
          return {
            status: "completed",
            output_text: JSON.stringify(questionOutput)
          };
        }
      }
    }
  });
  const confirmedProfile = { skills: ["JavaScript"] };
  const roleContext = {
    jobTitle: "Engineer",
    jobDescription: "role responsibilities"
  };
  const signal = new AbortController().signal;
  const result = await generator.generate({
    confirmedProfile,
    roleContext,
    signal
  });

  assert.equal(request.model, "configured-test-model");
  assert.deepEqual(JSON.parse(request.input), { confirmedProfile, roleContext });
  assert.equal(request.store, false);
  assert.equal(requestOptions.signal, signal);
  assert.equal(
    request.response_format.mime_type,
    "application/json"
  );
  assert.deepEqual(result.questions, questionOutput.questions);
  assert.equal(result.metadata.provider, "Google Gemini");
  assert.equal(result.metadata.model, "configured-test-model");
});

test("Gemini question generator fails closed for missing keys and invalid output", async () => {
  assert.equal(
    createGeminiInterviewQuestionGenerator({ apiKey: "" }),
    null
  );

  const generator = createGeminiInterviewQuestionGenerator({
    apiKey: "",
    client: {
      interactions: {
        async create() {
          return {
            status: "completed",
            output_text: JSON.stringify({
              questions: questionOutput.questions.map((question, index) =>
                index === 0
                  ? { ...question, referenceAnswer: "Do not expose an answer." }
                  : question
              )
            })
          };
        }
      }
    }
  });

  await assert.rejects(
    generator.generate({
      confirmedProfile: { skills: ["JavaScript"] },
      roleContext: {
        jobTitle: "Engineer",
        jobDescription: "role responsibilities"
      }
    }),
    (error) => error.code === "PARSER_INVALID_OUTPUT"
      && !error.message.includes("invented")
  );
});
