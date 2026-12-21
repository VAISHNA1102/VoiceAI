const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

function getConfiguredModel(primary, legacy, fallback = DEFAULT_GEMINI_MODEL) {
  const candidates = [primary, legacy, fallback];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  return fallback;
}

function getGeminiModels(env = process.env) {
  return {
    textModel: getConfiguredModel(
      env.GEMINI_TEXT_MODEL,
      env.GEMINI_MODEL
    ),
    transcriptionModel: getConfiguredModel(
      env.GEMINI_TRANSCRIPTION_MODEL,
      env.GEMINI_MODEL
    )
  };
}

module.exports = {
  DEFAULT_GEMINI_MODEL,
  getGeminiModels
};
