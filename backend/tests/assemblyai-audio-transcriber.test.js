const assert = require("node:assert/strict");
const test = require("node:test");
const createAssemblyAIAudioTranscriber =
  require("../src/services/parsing/assemblyai-audio-transcriber");

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail("Expected condition was not reached");
}

test("submits buffered audio asynchronously and returns completed transcript metadata", async () => {
  const calls = [];
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    pollingIntervalMs: 1,
    client: {
      transcripts: {
        async submit(params) {
          calls.push({ method: "submit", params });
          return { id: "transcript-1", status: "queued" };
        },
        async get(id) {
          calls.push({ method: "get", id });
          return calls.filter((call) => call.method === "get").length === 1
            ? { id, status: "processing" }
            : {
              id,
              status: "completed",
              text: " A faithful transcript. ",
              speech_model_used: "universal-3-5-pro"
            };
        },
        async delete(id) {
          calls.push({ method: "delete", id });
        }
      }
    }
  });

  const result = await transcriber.transcribe({
    audio: Buffer.from("synthetic audio"),
    mimeType: "audio/webm"
  });

  const submission = calls.find((call) => call.method === "submit").params;
  assert.ok(submission.audio instanceof Blob);
  assert.equal(submission.audio.type, "audio/webm");
  assert.equal(
    Buffer.from(await submission.audio.arrayBuffer()).toString(),
    "synthetic audio"
  );
  assert.deepEqual(submission.speech_models, ["universal-3-5-pro"]);
  assert.equal(calls.filter((call) => call.method === "get").length, 2);
  assert.deepEqual(result, {
    transcript: "A faithful transcript.",
    metadata: {
      provider: "assemblyai",
      model: "universal-3-5-pro"
    }
  });
});

test("uses the actual speech model reported by AssemblyAI", async () => {
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    client: {
      transcripts: {
        async submit() {
          return { id: "transcript-1" };
        },
        async get() {
          return {
            status: "completed",
            text: "Transcript",
            speech_model_used: "actual-provider-model"
          };
        },
        async delete() {}
      }
    }
  });

  const result = await transcriber.transcribe({
    audio: Buffer.from("synthetic audio"),
    mimeType: "audio/mpeg"
  });
  assert.equal(result.metadata.model, "actual-provider-model");
});

test("AssemblyAI transcriber is unavailable when its API key is missing", () => {
  assert.equal(createAssemblyAIAudioTranscriber({ apiKey: "" }), null);
});

test("provider submission errors map safely to existing transcription categories", async (t) => {
  const cases = [
    { status: 429, errorCode: "rate_limit_exceeded", expected: "TRANSCRIPTION_RATE_LIMITED" },
    { message: "Too many requests, try again later", expected: "TRANSCRIPTION_RATE_LIMITED" },
    { status: 401, errorCode: "invalid_api_key", expected: "TRANSCRIPTION_UNAVAILABLE" },
    { message: "Authorization header is invalid", expected: "TRANSCRIPTION_UNAVAILABLE" },
    { status: 400, errorCode: "bad_audio", expected: "TRANSCRIPTION_FAILED" },
    { status: 503, errorCode: "capacity_exceeded", expected: "TRANSCRIPTION_UNAVAILABLE" }
  ];

  for (const errorCase of cases) {
    await t.test(`maps provider error ${errorCase.status || errorCase.message}`, async () => {
      const diagnostics = [];
      const transcriber = createAssemblyAIAudioTranscriber({
        apiKey: "",
        client: {
          transcripts: {
            async submit() {
              const error = new Error(
                errorCase.message
                  || "private transcript, audio payload, and provider response"
              );
              error.status = errorCase.status;
              error.errorCode = errorCase.errorCode;
              throw error;
            },
            async get() {
              assert.fail("Polling should not start after submission failure");
            },
            async delete() {}
          }
        },
        diagnosticLogger: (diagnostic) => diagnostics.push(diagnostic)
      });

      await assert.rejects(
        transcriber.transcribe({
          audio: Buffer.from("private audio"),
          mimeType: "audio/mpeg"
        }),
        (error) => error.code === errorCase.expected
          && !error.message.includes("private")
      );

      assert.equal(diagnostics.length, 1);
      assert.equal(diagnostics[0].category, errorCase.expected);
      assert.equal(diagnostics[0].httpStatus, errorCase.status);
      assert.equal(diagnostics[0].errorCode, errorCase.errorCode);
      assert.equal(JSON.stringify(diagnostics).includes("private"), false);
    });
  }
});

test("failed AssemblyAI jobs return a sanitized transcription error", async () => {
  const diagnostics = [];
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    client: {
      transcripts: {
        async submit() {
          return { id: "transcript-1" };
        },
        async get() {
          return {
            status: "error",
            error: "private provider diagnostics and candidate content"
          };
        },
        async delete() {}
      }
    },
    diagnosticLogger: (diagnostic) => diagnostics.push(diagnostic)
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from("private audio"),
      mimeType: "audio/mpeg"
    }),
    (error) => error.code === "TRANSCRIPTION_FAILED"
      && !error.message.includes("private")
  );
  assert.equal(JSON.stringify(diagnostics).includes("private"), false);
});

test("a timeout during submission returns promptly and deletes a late transcript", async () => {
  const submission = createDeferred();
  const deleted = [];
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    timeoutMs: 15,
    client: {
      transcripts: {
        submit() {
          return submission.promise;
        },
        async get() {
          assert.fail("Polling should not start after a submission timeout");
        },
        async delete(id) {
          deleted.push(id);
        }
      }
    },
    diagnosticLogger: () => {}
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from("synthetic audio"),
      mimeType: "audio/wav"
    }),
    (error) => error.code === "TRANSCRIPTION_TIMEOUT"
  );

  submission.resolve({ id: "late-transcript" });
  await waitFor(() => deleted.includes("late-transcript"));
});

test("an abort during submission returns promptly and deletes a late transcript", async () => {
  const controller = new AbortController();
  const submission = createDeferred();
  const deleted = [];
  let submitCount = 0;
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    timeoutMs: 1000,
    client: {
      transcripts: {
        submit() {
          submitCount += 1;
          return submission.promise;
        },
        async get() {
          assert.fail("Polling should not start after submission is aborted");
        },
        async delete(id) {
          deleted.push(id);
        }
      }
    },
    diagnosticLogger: () => {}
  });

  const transcription = transcriber.transcribe({
    audio: Buffer.from("synthetic audio"),
    mimeType: "audio/wav",
    signal: controller.signal
  });
  await waitFor(() => submitCount === 1);
  controller.abort();

  await assert.rejects(
    transcription,
    (error) => error.code === "TRANSCRIPTION_TIMEOUT"
  );
  submission.resolve({ id: "aborted-transcript" });
  await waitFor(() => deleted.includes("aborted-transcript"));
});

test("a timeout during polling stops polling and requests transcript cleanup", async () => {
  const deleted = [];
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    timeoutMs: 15,
    client: {
      transcripts: {
        async submit() {
          return { id: "transcript-1" };
        },
        get() {
          return new Promise(() => {});
        },
        async delete(id) {
          deleted.push(id);
        }
      }
    },
    diagnosticLogger: () => {}
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from("synthetic audio"),
      mimeType: "audio/wav"
    }),
    (error) => error.code === "TRANSCRIPTION_TIMEOUT"
  );
  await waitFor(() => deleted.includes("transcript-1"));
});

test("an abort during polling prevents subsequent polls and requests cleanup", async () => {
  const controller = new AbortController();
  const firstPoll = createDeferred();
  const deleted = [];
  let pollCount = 0;
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    timeoutMs: 1000,
    pollingIntervalMs: 5,
    client: {
      transcripts: {
        async submit() {
          return { id: "transcript-1" };
        },
        get() {
          pollCount += 1;
          return firstPoll.promise;
        },
        async delete(id) {
          deleted.push(id);
        }
      }
    },
    diagnosticLogger: () => {}
  });

  const transcription = transcriber.transcribe({
    audio: Buffer.from("synthetic audio"),
    mimeType: "audio/mpeg",
    signal: controller.signal
  });
  await waitFor(() => pollCount === 1);
  controller.abort();

  await assert.rejects(
    transcription,
    (error) => error.code === "TRANSCRIPTION_TIMEOUT"
  );
  await waitFor(() => deleted.includes("transcript-1"));
  firstPoll.resolve({ id: "transcript-1", status: "processing" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(pollCount, 1);
});

test("an already-aborted signal prevents submission", async () => {
  const controller = new AbortController();
  controller.abort();
  let submitCount = 0;
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    client: {
      transcripts: {
        async submit() {
          submitCount += 1;
          return { id: "unexpected" };
        },
        async get() {},
        async delete() {}
      }
    },
    diagnosticLogger: () => {}
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from("synthetic audio"),
      mimeType: "audio/mpeg",
      signal: controller.signal
    }),
    (error) => error.code === "TRANSCRIPTION_TIMEOUT"
  );
  assert.equal(submitCount, 0);
});

test("AssemblyAI transcriber rejects empty transcript output", async () => {
  const transcriber = createAssemblyAIAudioTranscriber({
    apiKey: "",
    client: {
      transcripts: {
        async submit() {
          return { id: "transcript-1" };
        },
        async get() {
          return { status: "completed", text: "  " };
        },
        async delete() {}
      }
    },
    diagnosticLogger: () => {}
  });

  await assert.rejects(
    transcriber.transcribe({
      audio: Buffer.from("synthetic audio"),
      mimeType: "audio/mpeg"
    }),
    (error) => error.code === "TRANSCRIPTION_INVALID_OUTPUT"
  );
});
