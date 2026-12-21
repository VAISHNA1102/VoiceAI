const assert = require("node:assert/strict");
const test = require("node:test");
const createGeminiInterviewExtractor =
  require("../src/services/parsing/gemini-interview-extractor");

const output = {
  candidateDetails: {
    fullName: "Alex Candidate",
    email: "alex@example.test",
    phone: null
  },
  answers: [{
    assessmentQuestionId: "assessment-question-1",
    matchStatus: "MATCHED",
    questionText: "What did you build?",
    answerText: "Reusable components.",
    evidence: "I built reusable components."
  }],
  hrFeedback: null,
  overallRating: null
};

test("Gemini interview extractor uses the configured model and validates structured output", async () => {
  let request;
  let requestOptions;
  const client = {
    interactions: {
      async create(input, options) {
        request = input;
        requestOptions = options;
        return {
          status: "completed",
          output_text: JSON.stringify(output)
        };
      }
    }
  };
  const extractor = createGeminiInterviewExtractor({
    apiKey: "test-key-not-logged",
    model: "configured-test-model",
    client
  });
  const signal = new AbortController().signal;
  const result = await extractor.extract({
    transcript: "A private transcript.",
    questions: [{ id: "assessment-question-1", questionText: "What did you build?" }],
    signal
  });

  assert.equal(request.model, "configured-test-model");
  assert.equal(request.store, false);
  assert.equal(requestOptions.signal, signal);
  assert.deepEqual(JSON.parse(request.input), {
    transcript: "A private transcript.",
    preparedQuestions: [{
      id: "assessment-question-1",
      questionText: "What did you build?"
    }]
  });
  assert.equal(request.system_instruction.includes("protected characteristics"), true);
  assert.deepEqual(result, {
    ...output,
    metadata: {
      provider: "google-gemini",
      model: "configured-test-model"
    }
  });
});

test("Gemini interview extractor rejects invalid output and logs sanitized provider diagnostics", async () => {
  const invalidClient = {
    interactions: {
      async create() {
        return {
          status: "completed",
          output_text: JSON.stringify({ ...output, unexpected: "field" })
        };
      }
    }
  };
  const invalidExtractor = createGeminiInterviewExtractor({
    apiKey: "not-needed-with-injected-client",
    client: invalidClient
  });
  await assert.rejects(
    invalidExtractor.extract({ transcript: "Private transcript.", questions: [] }),
    (error) => error.code === "INTERVIEW_EXTRACTION_INVALID_OUTPUT"
  );

  const sensitiveValues = [
    "api-key-secret",
    "candidate-content-secret",
    "provider-body-secret"
  ];
  const diagnostics = [];
  const failingClient = {
    interactions: {
      async create() {
        throw Object.assign(
          new Error(`${sensitiveValues[1]} ${sensitiveValues[2]}`),
          {
            name: "APIError",
            status: 503,
            code: "UNAVAILABLE"
          }
        );
      }
    }
  };
  const failingExtractor = createGeminiInterviewExtractor({
    apiKey: sensitiveValues[0],
    client: failingClient,
    diagnosticLogger: (diagnostic) => diagnostics.push(diagnostic)
  });

  await assert.rejects(
    failingExtractor.extract({
      transcript: sensitiveValues[1],
      questions: []
    }),
    (error) => error.code === "INTERVIEW_EXTRACTION_UNAVAILABLE"
      && !sensitiveValues.some((value) => error.message.includes(value))
  );
  assert.deepEqual(diagnostics, [{
    provider: "google-gemini",
    errorName: "APIError",
    category: "INTERVIEW_EXTRACTION_UNAVAILABLE",
    stage: "interactions.create",
    httpStatus: 503,
    errorCode: "UNAVAILABLE"
  }]);
  assert.equal(
    sensitiveValues.some((value) => JSON.stringify(diagnostics).includes(value)),
    false
  );
});
