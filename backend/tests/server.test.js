const assert = require("node:assert/strict");
const test = require("node:test");
const { createProductionServices } = require("../src/server");

test("production services wire the AssemblyAI transcriber with configured credentials", () => {
  const services = createProductionServices({
    assemblyAiApiKey: "test-assemblyai-key"
  });

  assert.equal(typeof services.audioTranscriber.transcribe, "function");
});

test("production services leave transcription unavailable when credentials are missing", () => {
  const services = createProductionServices({ assemblyAiApiKey: "" });

  assert.equal(services.audioTranscriber, null);
});
