const assert = require("node:assert/strict");
const test = require("node:test");
const createGeminiResumeProfileParser =
  require("../src/services/parsing/gemini-resume-profile-parser");

const profile = {
  professionalSummary: null,
  currentRole: { title: null, company: null },
  totalExperienceYears: null,
  skills: [],
  employmentHistory: [],
  education: [],
  projects: [],
  achievements: [],
  certifications: []
};

test("Gemini parser returns structured output and sends only resume text", async () => {
  let request;
  let options;
  const parser = createGeminiResumeProfileParser({
    apiKey: "",
    model: "configured-test-model",
    client: {
      interactions: {
        async create(params, requestOptions) {
          request = params;
          options = requestOptions;
          return {
            status: "completed",
            output_text: JSON.stringify(profile)
          };
        }
      }
    }
  });
  const signal = new AbortController().signal;
  const result = await parser.parse({
    extractedText: "Synthetic resume text",
    fileType: "PDF",
    signal
  });

  assert.equal(request.model, "configured-test-model");
  assert.equal(request.input, "Synthetic resume text");
  assert.equal(request.store, false);
  assert.equal(options.signal, signal);
  assert.equal(
    request.response_format.mime_type,
    "application/json"
  );
  assert.ok(request.response_format.schema.properties.employmentHistory);
  assert.equal(result.proposedProfile.skills.length, 0);
  assert.equal(result.metadata.provider, "Google Gemini");
  assert.equal(result.metadata.model, "configured-test-model");
});

test("Gemini parser is unavailable when the API key is missing", () => {
  assert.equal(
    createGeminiResumeProfileParser({ apiKey: "" }),
    null
  );
});

test("Gemini parser rejects malformed JSON without exposing provider output", async () => {
  const parser = createGeminiResumeProfileParser({
    apiKey: "",
    client: {
      interactions: {
        async create() {
          return {
            status: "completed",
            output_text: "sensitive malformed provider output"
          };
        }
      }
    }
  });

  await assert.rejects(
    parser.parse({ extractedText: "Synthetic resume text" }),
    (error) => error.code === "PARSER_INVALID_OUTPUT"
      && !error.message.includes("sensitive")
  );
});

test("Gemini provider timeout, rate limit, and availability errors are classified safely", async () => {
  const cases = [
    { status: 408, code: "PARSER_TIMEOUT" },
    { status: 429, code: "PARSER_RATE_LIMITED" },
    { status: 503, code: "PARSER_UNAVAILABLE" }
  ];

  for (const expected of cases) {
    const parser = createGeminiResumeProfileParser({
      apiKey: "",
      client: {
        interactions: {
          async create() {
            const error = new Error("sensitive provider error");
            error.status = expected.status;
            throw error;
          }
        }
      }
    });

    await assert.rejects(
      parser.parse({ extractedText: "Synthetic resume text" }),
      (error) => error.code === expected.code
        && !error.message.includes("sensitive")
    );
  }
});

test("Gemini request diagnostics contain only allowlisted metadata", async () => {
  const secrets = [
    "resume-text-secret",
    "candidate-detail-secret",
    "api-key-secret",
    "provider-message-secret",
    "provider-body-secret"
  ];
  const errors = [
    Object.assign(new Error(secrets[3]), {
      name: "APIError",
      status: 503,
      code: "ECONNRESET",
      response: { status: 503, body: secrets[4] }
    }),
    Object.assign(new Error(secrets[3]), {
      name: `APIError-${secrets[1]}`,
      statusCode: 503,
      code: secrets[2],
      body: secrets[4]
    })
  ];
  const diagnostics = [];
  let nextError = errors[0];
  const parser = createGeminiResumeProfileParser({
    apiKey: secrets[2],
    diagnosticLogger: (diagnostic) => diagnostics.push(diagnostic),
    client: {
      interactions: {
        async create() {
          throw nextError;
        }
      }
    }
  });

  for (const error of errors) {
    nextError = error;
    await assert.rejects(
      parser.parse({ extractedText: secrets[0] }),
      (parserError) => parserError.code === "PARSER_UNAVAILABLE"
        && !secrets.some((secret) => parserError.message.includes(secret))
    );
  }

  assert.deepEqual(diagnostics, [
    {
      provider: "google-gemini",
      errorName: "APIError",
      category: "PARSER_UNAVAILABLE",
      httpStatus: 503,
      errorCode: "ECONNRESET"
    },
    {
      provider: "google-gemini",
      errorName: "OtherError",
      category: "PARSER_UNAVAILABLE",
      httpStatus: 503
    }
  ]);
  const loggedDiagnostics = JSON.stringify(diagnostics);
  assert.equal(secrets.some((secret) => loggedDiagnostics.includes(secret)), false);
});
