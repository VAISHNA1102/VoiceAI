const { AssemblyAI } = require("assemblyai");

const ASSEMBLYAI_MODEL = "universal-3-5-pro";
const DEFAULT_TRANSCRIPTION_TIMEOUT_MS = 900000;
const DEFAULT_POLLING_INTERVAL_MS = 3000;
const SAFE_PROVIDER_ERROR_CODES = new Set([
  "audio_too_large",
  "bad_audio",
  "capacity_exceeded",
  "invalid_api_key",
  "rate_limit_exceeded"
]);
const SAFE_PROVIDER_ERROR_NAMES = new Set([
  "AbortError",
  "Error",
  "TimeoutError",
  "TypeError"
]);

function createTranscriberError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function getTranscriptionTimeoutMs() {
  const configured = process.env.AUDIO_TRANSCRIPTION_TIMEOUT_MS;
  const timeoutMs = configured === undefined
    ? DEFAULT_TRANSCRIPTION_TIMEOUT_MS
    : Number(configured);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error("AUDIO_TRANSCRIPTION_TIMEOUT_MS must be a positive integer");
  }

  return timeoutMs;
}

function getProviderStatus(error) {
  const candidates = [
    error && error.status,
    error && error.statusCode,
    error && error.response && error.response.status
  ];

  for (const candidate of candidates) {
    const status = Number(candidate);
    if (Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }

  return null;
}

function getProviderCode(error) {
  const candidates = [error && error.errorCode, error && error.code];
  return candidates.find((candidate) =>
    typeof candidate === "string"
  )?.toLowerCase() || "";
}

function classifyProviderError(error, signal) {
  const status = getProviderStatus(error);
  const code = getProviderCode(error);
  const name = error && typeof error.name === "string"
    ? error.name.toLowerCase()
    : "";
  const message = error && typeof error.message === "string"
    ? error.message
    : "";
  const indicatesUnavailable = /\b(?:401|403|unauthori[sz]ed|forbidden|authentication|authorization|invalid api key|5\d\d|service unavailable|internal server error|bad gateway|gateway timeout|temporarily unavailable)\b/i
    .test(message);

  if (
    signal?.aborted
    || status === 408
    || status === 504
    || ["aborterror", "timeouterror"].includes(name)
    || ["etimedout", "deadline_exceeded"].includes(code)
    || /\b(?:408|504|timeout|timed out|deadline exceeded)\b/i.test(message)
  ) {
    return "TRANSCRIPTION_TIMEOUT";
  }

  if (
    status === 429
    || ["rate_limit_exceeded", "resource_exhausted"].includes(code)
    || /\b(?:429|rate.?limit|too many requests|quota)\b/i.test(message)
  ) {
    return "TRANSCRIPTION_RATE_LIMITED";
  }

  if (
    status === 401
    || status === 403
    || (status !== null && status >= 500)
    || ["econnreset", "econnrefused", "enotfound", "eai_again"].includes(code)
    || indicatesUnavailable
  ) {
    return "TRANSCRIPTION_UNAVAILABLE";
  }

  return "TRANSCRIPTION_FAILED";
}

function logProviderDiagnostic(error, category, diagnosticLogger, stage) {
  const rawName = error && typeof error.name === "string"
    ? error.name
    : "Error";
  const diagnostic = {
    provider: "assemblyai",
    errorName: SAFE_PROVIDER_ERROR_NAMES.has(rawName) ? rawName : "OtherError",
    category,
    stage
  };
  const status = getProviderStatus(error);
  const code = getProviderCode(error);

  if (status !== null) {
    diagnostic.httpStatus = status;
  }
  if (SAFE_PROVIDER_ERROR_CODES.has(code)) {
    diagnostic.errorCode = code;
  }

  diagnosticLogger(diagnostic);
}

function throwIfAborted(signal) {
  if (signal.aborted) {
    throw createTranscriberError("TRANSCRIPTION_TIMEOUT");
  }
}

function waitForPromise(promise, signal) {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createTranscriberError("TRANSCRIPTION_TIMEOUT"));
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    const onAbort = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(createTranscriberError("TRANSCRIPTION_TIMEOUT"));
    };

    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        reject(error);
      }
    );
  });
}

function waitForPollingInterval(intervalMs, signal) {
  throwIfAborted(signal);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, intervalMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(createTranscriberError("TRANSCRIPTION_TIMEOUT"));
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function isTranscriptId(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function createAssemblyAIAudioTranscriber({
  apiKey = process.env.ASSEMBLYAI_API_KEY,
  client,
  timeoutMs = getTranscriptionTimeoutMs(),
  pollingIntervalMs = DEFAULT_POLLING_INTERVAL_MS,
  diagnosticLogger = (diagnostic) => console.warn(diagnostic)
} = {}) {
  const configuredApiKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!configuredApiKey && !client) {
    return null;
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new Error("Transcription timeout must be a positive integer");
  }
  if (!Number.isSafeInteger(pollingIntervalMs) || pollingIntervalMs < 1) {
    throw new Error("Transcription polling interval must be a positive integer");
  }

  const assemblyAI = client || new AssemblyAI({ apiKey: configuredApiKey });

  return {
    async transcribe({ audio, mimeType, signal: externalSignal }) {
      if (!Buffer.isBuffer(audio) || typeof mimeType !== "string" || !mimeType.trim()) {
        throw createTranscriberError("TRANSCRIPTION_FAILED");
      }

      const controller = new AbortController();
      const signal = controller.signal;
      let transcriptId = null;
      let cleanupRequested = false;
      let stage = "transcripts.submit";
      const timeout = setTimeout(() => controller.abort(), timeoutMs);

      const forwardAbort = () => controller.abort();
      if (externalSignal?.aborted) {
        controller.abort();
      } else {
        externalSignal?.addEventListener("abort", forwardAbort, { once: true });
      }

      function requestTranscriptCleanup(id) {
        if (!isTranscriptId(id) || cleanupRequested) {
          return;
        }

        cleanupRequested = true;
        Promise.resolve()
          .then(() => assemblyAI.transcripts.delete(id))
          .catch((error) => {
            logProviderDiagnostic(
              error,
              "TRANSCRIPTION_CLEANUP_FAILED",
              diagnosticLogger,
              "transcripts.delete"
            );
          });
      }

      const onOperationAbort = () => requestTranscriptCleanup(transcriptId);
      signal.addEventListener("abort", onOperationAbort, { once: true });

      try {
        throwIfAborted(signal);
        const submission = Promise.resolve().then(() => {
          throwIfAborted(signal);
          return assemblyAI.transcripts.submit({
            audio: new Blob([audio], { type: mimeType }),
            speech_models: [ASSEMBLYAI_MODEL]
          });
        });
        submission.then(
          (submitted) => {
            if (signal.aborted) {
              requestTranscriptCleanup(submitted && submitted.id);
            }
          },
          () => {}
        );

        const submitted = await waitForPromise(submission, signal);
        transcriptId = submitted && submitted.id;
        if (!isTranscriptId(transcriptId)) {
          throw createTranscriberError("TRANSCRIPTION_INVALID_OUTPUT");
        }
        throwIfAborted(signal);

        while (true) {
          stage = "transcripts.get";
          throwIfAborted(signal);
          const polling = Promise.resolve().then(() => {
            throwIfAborted(signal);
            return assemblyAI.transcripts.get(transcriptId);
          });
          const current = await waitForPromise(
            polling,
            signal
          );
          throwIfAborted(signal);

          if (current && current.status === "completed") {
            if (typeof current.text !== "string" || !current.text.trim()) {
              throw createTranscriberError("TRANSCRIPTION_INVALID_OUTPUT");
            }

            return {
              transcript: current.text.trim(),
              metadata: {
                provider: "assemblyai",
                model: typeof current.speech_model_used === "string"
                  && current.speech_model_used.trim()
                  ? current.speech_model_used.trim()
                  : ASSEMBLYAI_MODEL
              }
            };
          }

          if (current && current.status === "error") {
            throw createTranscriberError("TRANSCRIPTION_FAILED");
          }
          if (!current || !["queued", "processing"].includes(current.status)) {
            throw createTranscriberError("TRANSCRIPTION_INVALID_OUTPUT");
          }

          await waitForPollingInterval(pollingIntervalMs, signal);
        }
      } catch (error) {
        const code = error && typeof error.code === "string"
          && error.code.startsWith("TRANSCRIPTION_")
          ? error.code
          : classifyProviderError(error, signal);
        if (signal.aborted) {
          requestTranscriptCleanup(transcriptId);
        }
        logProviderDiagnostic(error, code, diagnosticLogger, stage);
        throw createTranscriberError(code);
      } finally {
        clearTimeout(timeout);
        externalSignal?.removeEventListener("abort", forwardAbort);
        signal.removeEventListener("abort", onOperationAbort);
      }
    }
  };
}

module.exports = createAssemblyAIAudioTranscriber;
