const assert = require("node:assert/strict");
const test = require("node:test");
const createGeminiAudioTranscriber =
  require("../src/services/parsing/gemini-audio-transcriber");

test("Gemini audio transcriber uploads private audio, requests a transcript, and deletes the provider copy", async () => {
  let uploadedBlob;
  let interactionRequest;
  let interactionOptions;
  const deletedFiles = [];
  const client = {
    files: {
      async upload({ file, config }) {
        uploadedBlob = file;
        assert.equal(config.mimeType, "audio/mpeg");
        assert.equal(config.displayName, "interview-audio");
        return { name: "files/test-audio", uri: "https://provider.test/audio" };
      },
      async delete({ name }) {
        deletedFiles.push(name);
      }
    },
    interactions: {
      async create(request, options) {
        interactionRequest = request;
        interactionOptions = options;
        return {
          status: "completed",
          output_text: " A faithful transcript. "
        };
      }
    }
  };
  const transcriber = createGeminiAudioTranscriber({
    apiKey: "",
    model: "configured-test-model",
    client
  });
  const signal = new AbortController().signal;
  const result = await transcriber.transcribe({
    audio: Buffer.from("synthetic audio"),
    mimeType: "audio/mpeg",
    signal
  });

  assert.ok(uploadedBlob instanceof Blob);
  assert.equal(
    Buffer.from(await uploadedBlob.arrayBuffer()).toString(),
    "synthetic audio"
  );
  assert.equal(interactionRequest.model, "configured-test-model");
  assert.equal(interactionRequest.input[1].type, "audio");
  assert.equal(interactionRequest.input[1].uri, "https://provider.test/audio");
  assert.equal(interactionRequest.input[1].mime_type, "audio/mpeg");
  assert.equal(interactionRequest.store, false);
  assert.equal(interactionOptions.signal, signal);
  assert.deepEqual(result, {
    transcript: "A faithful transcript.",
    metadata: {
      provider: "google-gemini",
      model: "configured-test-model"
    }
  });
  assert.deepEqual(deletedFiles, ["files/test-audio"]);
});

test("Gemini audio transcriber is unavailable without credentials and sanitizes provider errors", async () => {
  assert.equal(createGeminiAudioTranscriber({ apiKey: "" }), null);

  const secrets = [
    "api-key-secret",
    "candidate-audio-secret",
    "audio-content-secret",
    "provider-body-secret"
  ];
  const diagnostics = [];
  const client = {
    files: {
      async upload() {
        return { name: "files/test-audio", uri: "https://provider.test/audio" };
      },
      async delete() {}
    },
    interactions: {
      async create() {
        throw Object.assign(new Error(
          `429 Rate limit exceeded; audio=${secrets[2]}; Authorization: Bearer ${secrets[0]}`
        ), {
          name: "RateLimitError",
          status: 429,
          code: "RESOURCE_EXHAUSTED",
          body: secrets[3]
        });
      }
    }
  };
  const transcriber = createGeminiAudioTranscriber({
    apiKey: secrets[0],
    client,
    diagnosticLogger: (diagnostic) => diagnostics.push(diagnostic)
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from(secrets[1]),
      mimeType: "audio/mpeg"
    }),
    (error) => error.code === "TRANSCRIPTION_RATE_LIMITED"
      && !secrets.some((secret) => error.message.includes(secret))
  );

  assert.deepEqual(diagnostics, [{
    provider: "google-gemini",
    errorName: "RateLimitError",
    category: "TRANSCRIPTION_RATE_LIMITED",
    stage: "interactions.create",
    message: "429 Rate limit exceeded; [CONTENT_REDACTED]; Authorization=[REDACTED]",
    httpStatus: 429,
    errorCode: "RESOURCE_EXHAUSTED"
  }]);
  assert.equal(
    secrets.some((secret) => JSON.stringify(diagnostics).includes(secret)),
    false
  );
});
