const assert = require("node:assert/strict");
const test = require("node:test");
const {
  DEFAULT_GEMINI_MODEL,
  getGeminiModels
} = require("../src/config/gemini");

test("Gemini task models use task-specific configuration", () => {
  assert.deepEqual(getGeminiModels({
    GEMINI_TEXT_MODEL: "gemini-3.5-flash-lite",
    GEMINI_TRANSCRIPTION_MODEL: "gemini-4-hydrogen",
    GEMINI_MODEL: "legacy-model"
  }), {
    textModel: "gemini-3.5-flash-lite",
    transcriptionModel: "gemini-4-hydrogen"
  });
});

test("Gemini task models fall back to the legacy model", () => {
  assert.deepEqual(getGeminiModels({
    GEMINI_MODEL: "legacy-model"
  }), {
    textModel: "legacy-model",
    transcriptionModel: "legacy-model"
  });
});

test("Gemini task models preserve the existing default", () => {
  assert.deepEqual(getGeminiModels({}), {
    textModel: DEFAULT_GEMINI_MODEL,
    transcriptionModel: DEFAULT_GEMINI_MODEL
  });
});

test("Gemini task model resolution ignores blank task-specific values", () => {
  assert.deepEqual(getGeminiModels({
    GEMINI_TEXT_MODEL: " ",
    GEMINI_TRANSCRIPTION_MODEL: "",
    GEMINI_MODEL: "legacy-model"
  }), {
    textModel: "legacy-model",
    transcriptionModel: "legacy-model"
  });
});
