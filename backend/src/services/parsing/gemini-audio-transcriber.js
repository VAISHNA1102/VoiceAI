const { GoogleGenAI } = require("@google/genai");

const SAFE_ERROR_CODES = new Set([
  "ABORTED",
  "CANCELLED",
  "DEADLINE_EXCEEDED",
  "ECONNABORTED",
  "ECONNREFUSED",
  "ECONNRESET",
  "EAI_AGAIN",
  "ENOTFOUND",
  "ETIMEDOUT",
  "INTERNAL",
  "INVALID_ARGUMENT",
  "NOT_FOUND",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "UNAUTHENTICATED",
  "UNAVAILABLE",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET"
]);
const TRANSCRIPTION_ERROR_CODES = new Set([
  "TRANSCRIPTION_FAILED",
  "TRANSCRIPTION_INVALID_OUTPUT",
  "TRANSCRIPTION_RATE_LIMITED",
  "TRANSCRIPTION_TIMEOUT",
  "TRANSCRIPTION_UNAVAILABLE"
]);

function createTranscriberError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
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

function classifyProviderError(error) {
  const status = getProviderStatus(error);
  if (status === 429
      || (error && (
        error.name === "RateLimitError"
        || error.code === "RESOURCE_EXHAUSTED"
      ))) {
    return "TRANSCRIPTION_RATE_LIMITED";
  }
  if (status === 408
      || status === 504
      || (error && (
        error.name === "RequestTimeoutError"
        || error.name === "AbortError"
        || error.code === "ETIMEDOUT"
      ))) {
    return "TRANSCRIPTION_TIMEOUT";
  }
  if ((status !== null && status >= 500)
      || (error && ["ECONNRESET", "ECONNREFUSED", "ENOTFOUND"].includes(error.code))) {
    return "TRANSCRIPTION_UNAVAILABLE";
  }
  return "TRANSCRIPTION_FAILED";
}

function logProviderDiagnostic(error, category, diagnosticLogger, stage) {
  const rawErrorName = error && typeof error.name === "string"
    ? error.name
    : "Error";
  const errorName = /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(rawErrorName)
    ? rawErrorName
    : "OtherError";
  const rawMessage = error && typeof error.message === "string"
    ? error.message
    : "";
  const structuredDetailsStart = rawMessage.search(/(?:^|:\s*)[\[{]/);
  const messageWithoutStructuredDetails = structuredDetailsStart >= 0
    ? `${rawMessage.slice(0, structuredDetailsStart).trim()} (structured details redacted)`
    : rawMessage;
  const message = messageWithoutStructuredDetails
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]")
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/(authorization|x-goog-api-key)\s*[:=]\s*(?:Bearer\s+)?[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/data:[^\s,;]+/gi, "[AUDIO_REDACTED]")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL_REDACTED]")
    .replace(/\b(?:audio|transcript|candidate|resume|prompt)(?:\s+(?:content|text|data|details))?\s*[:=]\s*[^,;]+/gi, "[CONTENT_REDACTED]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\b[A-Za-z0-9+/=_-]{128,}\b/g, "[REDACTED]")
    .trim();
  const safeMessage = message.slice(0, 240);

  const diagnostic = {
    provider: "google-gemini",
    errorName,
    category,
    stage,
    message: safeMessage || "Provider request failed"
  };
  const status = getProviderStatus(error);

  if (status !== null) {
    diagnostic.httpStatus = status;
  }
  const errorCode = error && typeof error.code === "string"
    ? error.code
    : "";
  if (SAFE_ERROR_CODES.has(errorCode)) {
    diagnostic.errorCode = errorCode;
  } else if (/^[A-Z][A-Z0-9_]{0,63}$/.test(errorCode)) {
    diagnostic.errorCode = errorCode;
  }

  diagnosticLogger(diagnostic);
}

function createGeminiAudioTranscriber({
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || "gemini-4-hydrogen",
  client,
  diagnosticLogger = (diagnostic) => console.warn(diagnostic)
} = {}) {
  const configuredApiKey = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!configuredApiKey && !client) {
    return null;
  }

  const genai = client || new GoogleGenAI({ apiKey: configuredApiKey });
  const configuredModel = typeof model === "string" && model.trim()
    ? model.trim()
    : "gemini-4-hydrogen";

  return {
    async transcribe({ audio, mimeType, signal }) {
      let uploadedFile;
      let result;
      let transcriptionError;
      let cleanupFailed = false;
      let stage = "files.upload";
      try {
        uploadedFile = await genai.files.upload({
          file: new Blob([audio], { type: mimeType }),
          config: {
            mimeType,
            displayName: "interview-audio",
            abortSignal: signal
          }
        });

        if (!uploadedFile
            || typeof uploadedFile.uri !== "string"
            || !uploadedFile.uri
            || typeof uploadedFile.name !== "string"
            || !uploadedFile.name) {
          throw createTranscriberError("TRANSCRIPTION_INVALID_OUTPUT");
        }

        stage = "interactions.create";
        const interaction = await genai.interactions.create({
          model: configuredModel,
          input: [
            {
              type: "text",
              text: [
                "Transcribe the supplied interview audio faithfully and verbatim.",
                "Preserve the spoken wording; do not summarize, interpret, or add details.",
                "Use speaker labels only when speakers are distinguishable.",
                "Return only the transcript text."
              ].join(" ")
            },
            {
              type: "audio",
              uri: uploadedFile.uri,
              mime_type: mimeType
            }
          ],
          store: false
        }, { signal });

        if (!interaction
            || interaction.status !== "completed"
            || typeof interaction.output_text !== "string"
            || !interaction.output_text.trim()) {
          throw createTranscriberError("TRANSCRIPTION_INVALID_OUTPUT");
        }

        result = {
          transcript: interaction.output_text.trim(),
          metadata: {
            provider: "google-gemini",
            model: configuredModel
          }
        };
      } catch (error) {
        const code = error && TRANSCRIPTION_ERROR_CODES.has(error.code)
          ? error.code
          : classifyProviderError(error);
        logProviderDiagnostic(error, code, diagnosticLogger, stage);
        transcriptionError = createTranscriberError(code);
      } finally {
        if (uploadedFile && uploadedFile.name) {
          try {
            await genai.files.delete({ name: uploadedFile.name });
          } catch (error) {
            logProviderDiagnostic(
              error,
              "TRANSCRIPTION_FILE_CLEANUP_FAILED",
              diagnosticLogger,
              "files.delete"
            );
            cleanupFailed = true;
          }
        }
      }

      if (transcriptionError) {
        throw transcriptionError;
      }
      if (cleanupFailed) {
        throw createTranscriberError("TRANSCRIPTION_CLEANUP_FAILED");
      }

      return result;
    }
  };
}

module.exports = createGeminiAudioTranscriber;
