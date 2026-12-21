const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const createApp = require("../src/app");
const createLocalAudioStorage =
  require("../src/services/storage/local-audio-storage");
const {
  DEFAULT_MAX_AUDIO_SIZE_BYTES,
  getMaxAudioSize
} = require("../src/middleware/assessment-audio-upload");

const jwtConfig = {
  secret: "assessment-audio-tests-secret-at-least-32-bytes",
  expiresIn: "15m"
};
const candidateId = "audio-test-candidate";
const assessmentId = "audio-test-assessment";
const hrId = "audio-test-hr";

test("the default audio upload limit accommodates ten-minute PCM recordings", () => {
  assert.equal(DEFAULT_MAX_AUDIO_SIZE_BYTES, 125 * 1024 * 1024);
  assert.equal(getMaxAudioSize(), DEFAULT_MAX_AUDIO_SIZE_BYTES);
});

function createFakePrisma({ role = "HR", assessmentExists = true } = {}) {
  const user = { id: hrId, name: "Audio HR", email: "audio-hr@example.test", role };
  const assessment = { id: assessmentId, candidateId };
  const audioNotes = [];
  const activities = [];
  let nextAudioId = 1;
  let nextActivityId = 1;

  const prismaClient = {
    user: {
      async findUnique({ where }) {
        return where.id === user.id ? user : null;
      }
    },
    assessment: {
      async findFirst({ where }) {
        return assessmentExists
          && where.id === assessment.id
          && where.candidateId === assessment.candidateId
          ? assessment
          : null;
      }
    },
    audioNote: {
      async create({ data, select }) {
        const note = {
          id: `audio-note-${nextAudioId++}`,
          ...data,
          uploadedAt: new Date(),
          transcriptionStatus: "PENDING",
          transcript: null,
          transcriptionProvider: null,
          transcriptionModel: null,
          transcriptionStartedAt: null,
          transcribedAt: null,
          transcriptionErrorCode: null,
          transcriptionRunId: null
        };
        audioNotes.push(note);
        return Object.fromEntries(
          Object.keys(select).map((field) => [field, note[field]])
        );
      },
      async updateMany({ where, data }) {
        const note = audioNotes.find((entry) => {
          if (entry.id !== where.id
              || (where.assessmentId && entry.assessmentId !== where.assessmentId)
              || (where.transcriptionRunId
                && entry.transcriptionRunId !== where.transcriptionRunId)) {
            return false;
          }

          const statusCondition = where.transcriptionStatus;
          if (typeof statusCondition === "string") {
            return entry.transcriptionStatus === statusCondition;
          }
          return !statusCondition
            || statusCondition.in.includes(entry.transcriptionStatus);
        });
        if (!note) {
          return { count: 0 };
        }

        Object.assign(note, data);
        return { count: 1 };
      },
      async findMany({ where, orderBy }) {
        return audioNotes
          .filter((note) => note.assessmentId === where.assessmentId)
          .sort((left, right) => orderBy.uploadedAt === "desc"
            ? right.uploadedAt - left.uploadedAt
            : left.uploadedAt - right.uploadedAt)
          .map(({ storageKey, ...metadata }) => metadata);
      },
      async findFirst({ where }) {
        const note = audioNotes.find(
          (entry) => entry.id === where.id && entry.assessmentId === where.assessmentId
        );
        return note ? { ...note } : null;
      }
    },
    candidateActivity: {
      async create({ data }) {
        const activity = {
          id: `activity-${nextActivityId++}`,
          createdAt: new Date(),
          ...data
        };
        activities.push(activity);
        return activity;
      }
    },
    async $transaction(callback) {
      return callback(prismaClient);
    }
  };

  return { prismaClient, audioNotes, activities };
}

function tokenFor(subject = hrId) {
  return jwt.sign({}, jwtConfig.secret, { subject, expiresIn: "15m" });
}

async function startTestServer(app, t) {
  const server = app.listen(0);
  await once(server, "listening");
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function createAudioTestContext(t, options = {}) {
  const fake = createFakePrisma(options);
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), "voice-ai-audio-"));
  const storage = createLocalAudioStorage({ rootDir: storageDir });
  fake.prismaClient.user.findUnique = async ({ where }) =>
    where.id === hrId
      ? {
        id: hrId,
        name: "Audio HR",
        email: "audio-hr@example.test",
        role: options.role || "HR"
      }
      : null;
  const app = createApp({
    prismaClient: fake.prismaClient,
    jwtConfigProvider: () => jwtConfig,
    assessmentAudioStorage: storage,
    audioMaxFileSizeBytes: options.maxFileSizeBytes || 1024,
    audioTranscriber: options.audioTranscriber || null,
    audioTranscriptionTimeoutMs: options.audioTranscriptionTimeoutMs
  });
  const baseUrl = await startTestServer(app, t);

  t.after(async () => {
    await fs.rm(storageDir, { recursive: true, force: true });
  });

  return {
    ...fake,
    baseUrl,
    storageDir,
    token: tokenFor()
  };
}

function audioForm(buffer, filename, mimeType) {
  const form = new FormData();
  form.append("audio", new Blob([buffer], { type: mimeType }), filename);
  return form;
}

function uploadAudio(context, {
  buffer = Buffer.from("audio fixture"),
  filename,
  mimeType
}) {
  return fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${context.token}` },
      body: audioForm(buffer, filename, mimeType)
    }
  );
}

function transcriptionUrl(context, audioId) {
  return `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/transcription`;
}

function transcribeAudio(context, audioId) {
  return fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioId}/transcribe`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${context.token}` }
    }
  );
}

test("audio upload accepts supported formats, stores privately, lists metadata, and downloads securely", async (t) => {
  const context = await createAudioTestContext(t);
  const formats = [
    {
      filename: "..\\..\\note.mp3",
      expectedFilename: "note.mp3",
      mimeType: "audio/mpeg"
    },
    { filename: "note.wav", mimeType: "audio/wav" },
    { filename: "note.m4a", mimeType: "audio/mp4" },
    { filename: "note.webm", mimeType: "audio/webm" }
  ];

  for (const [index, format] of formats.entries()) {
    const buffer = Buffer.from(`audio fixture ${index}`);
    const response = await uploadAudio(context, { ...format, buffer });
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(
      body.data.audioNote.originalFilename,
      format.expectedFilename || format.filename
    );
    assert.equal(body.data.audioNote.mimeType, format.mimeType);
    assert.equal(body.data.audioNote.fileSize, buffer.length);
    assert.equal(body.data.audioNote.uploadedById, hrId);
    assert.equal("storageKey" in body.data.audioNote, false);
    assert.equal("storagePath" in body.data.audioNote, false);
    assert.match(
      context.audioNotes[index].storageKey,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(mp3|wav|m4a|webm)$/i
    );
    assert.notEqual(context.audioNotes[index].storageKey, format.filename);
  }

  assert.equal((await fs.readdir(context.storageDir)).length, formats.length);
  assert.equal(
    context.activities.filter((activity) =>
      activity.eventType === "AUDIO_UPLOADED"
    ).length,
    formats.length
  );

  const collectionUrl =
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio`;
  const listResponse = await fetch(collectionUrl, {
    headers: { authorization: `Bearer ${context.token}` }
  });
  const listBody = await listResponse.json();
  assert.equal(listResponse.status, 200);
  assert.equal(listBody.data.audioNotes.length, formats.length);
  assert.equal("storageKey" in listBody.data.audioNotes[0], false);

  const note = context.audioNotes[0];
  const downloadResponse = await fetch(
    `${collectionUrl}/${note.id}/download`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(downloadResponse.status, 200);
  assert.equal(downloadResponse.headers.get("content-type"), "audio/mpeg");
  assert.match(downloadResponse.headers.get("content-disposition"), /note\.mp3/);
  assert.equal(downloadResponse.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(
    Buffer.from(await downloadResponse.arrayBuffer()),
    Buffer.from("audio fixture 0")
  );
});

test("audio upload rejects unsupported or mismatched types and enforces the configured size limit", async (t) => {
  const context = await createAudioTestContext(t, { maxFileSizeBytes: 1024 });

  const unsupported = await uploadAudio(context, {
    filename: "notes.txt",
    mimeType: "text/plain"
  });
  assert.equal(unsupported.status, 415);

  const mismatched = await uploadAudio(context, {
    filename: "notes.mp3",
    mimeType: "audio/wav"
  });
  assert.equal(mismatched.status, 415);

  const oversized = await uploadAudio(context, {
    buffer: Buffer.alloc(1025),
    filename: "large.mp3",
    mimeType: "audio/mpeg"
  });
  assert.equal(oversized.status, 413);
  assert.equal(context.audioNotes.length, 0);
  assert.equal((await fs.readdir(context.storageDir)).length, 0);
});

test("audio endpoints require an owned assessment and authenticated HR access", async (t) => {
  const context = await createAudioTestContext(t);
  const basePath =
    `/api/candidates/${candidateId}/assessments/${assessmentId}/audio`;
  const unauthorized = await fetch(`${context.baseUrl}${basePath}`, {
    method: "POST",
    body: audioForm(Buffer.from("audio"), "note.mp3", "audio/mpeg")
  });
  assert.equal(unauthorized.status, 401);
  const unauthorizedList = await fetch(`${context.baseUrl}${basePath}`);
  assert.equal(unauthorizedList.status, 401);
  const unauthorizedDownload = await fetch(
    `${context.baseUrl}${basePath}/not-found/download`
  );
  assert.equal(unauthorizedDownload.status, 401);

  const missingContext = await createAudioTestContext(t, {
    assessmentExists: false
  });
  const missingAssessment = await uploadAudio(missingContext, {
    filename: "note.mp3",
    mimeType: "audio/mpeg"
  });
  assert.equal(missingAssessment.status, 404);
  assert.equal(missingContext.audioNotes.length, 0);

  const wrongCandidate = await fetch(
    `${context.baseUrl}/api/candidates/other-candidate/assessments/${assessmentId}/audio`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongCandidate.status, 404);

  const nonHr = await createAudioTestContext(t, { role: "RECRUITER" });
  const forbidden = await fetch(`${nonHr.baseUrl}${basePath}`, {
    headers: { authorization: `Bearer ${nonHr.token}` }
  });
  assert.equal(forbidden.status, 403);
});

test("audio downloads enforce assessment ownership and storage keys reject traversal", async (t) => {
  const context = await createAudioTestContext(t);
  const uploadResponse = await uploadAudio(context, {
    filename: "voice.mp3",
    mimeType: "audio/mpeg"
  });
  const uploaded = (await uploadResponse.json()).data.audioNote;

  const wrongAssessment = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/wrong-assessment/audio/${uploaded.id}/download`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongAssessment.status, 404);

  const wrongAudio = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio/not-found/download`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongAudio.status, 404);

  const storage = createLocalAudioStorage({ rootDir: context.storageDir });
  assert.throws(
    () => storage.read("../outside.mp3"),
    /Invalid audio storage key/
  );
});

test("transcription stores a provider transcript and preserves completed results", async (t) => {
  let calls = 0;
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe({ audio, mimeType, signal }) {
        calls += 1;
        assert.deepEqual(Buffer.from(audio), Buffer.from("audio fixture"));
        assert.equal(mimeType, "audio/mpeg");
        assert.ok(signal instanceof AbortSignal);
        return {
          transcript: "A faithful interview recap.",
          metadata: { provider: "google-gemini", model: "configured-test-model" }
        };
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;

  const response = await transcribeAudio(context, audioNote.id);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.transcription, {
    audioId: audioNote.id,
    status: "COMPLETED",
    transcript: "A faithful interview recap.",
    provider: "google-gemini",
    model: "configured-test-model",
    startedAt: context.audioNotes[0].transcriptionStartedAt.toISOString(),
    completedAt: context.audioNotes[0].transcribedAt.toISOString(),
    errorCode: null
  });
  assert.equal("storageKey" in body.data.transcription, false);

  const repeated = await transcribeAudio(context, audioNote.id);
  assert.equal(repeated.status, 200);
  assert.equal(calls, 1);
  assert.equal(context.audioNotes[0].transcript, "A faithful interview recap.");
  assert.deepEqual(
    context.activities.map((activity) => activity.eventType),
    ["AUDIO_UPLOADED", "TRANSCRIPTION_COMPLETED"]
  );
  assert.equal(context.activities[1].actorType, "SYSTEM");

  const readResponse = await fetch(transcriptionUrl(context, audioNote.id), {
    headers: { authorization: `Bearer ${context.token}` }
  });
  const readBody = await readResponse.json();
  assert.equal(readResponse.status, 200);
  assert.equal(readBody.data.transcription.transcript, "A faithful interview recap.");
});

test("transcription requires provider configuration and safely records provider failures", async (t) => {
  const unconfigured = await createAudioTestContext(t);
  const uploadResponse = await uploadAudio(unconfigured, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;
  const unavailable = await transcribeAudio(unconfigured, audioNote.id);
  const unavailableBody = await unavailable.json();
  assert.equal(unavailable.status, 503);
  assert.equal(unavailableBody.code, "TRANSCRIPTION_UNAVAILABLE");
  assert.equal(unavailableBody.message, "AssemblyAI audio transcription is not configured");
  assert.equal(unconfigured.audioNotes[0].transcriptionStatus, "PENDING");

  const failed = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe() {
        const error = new Error("sensitive provider response");
        error.code = "TRANSCRIPTION_UNAVAILABLE";
        throw error;
      }
    }
  });
  const failedUpload = await uploadAudio(failed, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const failedAudio = (await failedUpload.json()).data.audioNote;
  const failureResponse = await transcribeAudio(failed, failedAudio.id);
  const failureBody = await failureResponse.json();
  assert.equal(failureResponse.status, 503);
  assert.equal(failureBody.code, "TRANSCRIPTION_UNAVAILABLE");
  assert.equal(JSON.stringify(failureBody).includes("sensitive provider response"), false);
  assert.equal(failed.audioNotes[0].transcriptionStatus, "FAILED");
  assert.equal(
    failed.audioNotes[0].transcriptionErrorCode,
    "TRANSCRIPTION_UNAVAILABLE"
  );
  assert.equal(failed.audioNotes[0].transcript, null);
});

test("AssemblyAI transcription metadata is persisted through the existing lifecycle", async (t) => {
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe() {
        return {
          transcript: "AssemblyAI interview transcript.",
          metadata: {
            provider: "assemblyai",
            model: "universal-3-5-pro"
          }
        };
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;

  const response = await transcribeAudio(context, audioNote.id);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.transcription, {
    audioId: audioNote.id,
    status: "COMPLETED",
    transcript: "AssemblyAI interview transcript.",
    provider: "assemblyai",
    model: "universal-3-5-pro",
    startedAt: context.audioNotes[0].transcriptionStartedAt.toISOString(),
    completedAt: context.audioNotes[0].transcribedAt.toISOString(),
    errorCode: null
  });
  assert.equal(context.audioNotes[0].transcriptionStatus, "COMPLETED");
});

test("transcription rejects unsupported provider metadata without persisting output", async (t) => {
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe() {
        return {
          transcript: "Should not be persisted.",
          metadata: { provider: "unknown-provider", model: "test-model" }
        };
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;

  const response = await transcribeAudio(context, audioNote.id);
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.code, "TRANSCRIPTION_INVALID_OUTPUT");
  assert.equal(context.audioNotes[0].transcriptionStatus, "FAILED");
  assert.equal(context.audioNotes[0].transcript, null);
});

test("Gemini quota errors return a safe rate-limit response", async (t) => {
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe() {
        const error = new Error("provider quota details");
        error.code = "TRANSCRIPTION_RATE_LIMITED";
        throw error;
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;
  const response = await transcribeAudio(context, audioNote.id);
  const body = await response.json();

  assert.equal(response.status, 429);
  assert.equal(body.code, "TRANSCRIPTION_RATE_LIMITED");
  assert.equal(JSON.stringify(body).includes("provider quota details"), false);
  assert.equal(context.audioNotes[0].transcriptionStatus, "FAILED");
});

test("transcription endpoints enforce authentication and candidate assessment ownership", async (t) => {
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      async transcribe() {
        return {
          transcript: "Synthetic transcript.",
          metadata: { provider: "google-gemini", model: "test-model" }
        };
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;
  const transcriptionPath =
    `/api/candidates/${candidateId}/assessments/${assessmentId}/audio/${audioNote.id}`;

  assert.equal((await fetch(
    `${context.baseUrl}${transcriptionPath}/transcribe`,
    { method: "POST" }
  )).status, 401);
  assert.equal((await fetch(
    `${context.baseUrl}${transcriptionPath}/transcription`
  )).status, 401);

  const wrongCandidate = await fetch(
    `${context.baseUrl}/api/candidates/other-candidate/assessments/${assessmentId}/audio/${audioNote.id}/transcribe`,
    { method: "POST", headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongCandidate.status, 404);
  const wrongAssessment = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/wrong-assessment/audio/${audioNote.id}/transcription`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongAssessment.status, 404);
  const wrongAudio = await fetch(
    `${context.baseUrl}/api/candidates/${candidateId}/assessments/${assessmentId}/audio/not-owned/transcription`,
    { headers: { authorization: `Bearer ${context.token}` } }
  );
  assert.equal(wrongAudio.status, 404);

  const nonHr = await createAudioTestContext(t, { role: "RECRUITER" });
  const forbidden = await fetch(
    `${nonHr.baseUrl}${transcriptionPath}/transcription`,
    { headers: { authorization: `Bearer ${nonHr.token}` } }
  );
  assert.equal(forbidden.status, 403);
});

test("concurrent transcription requests do not start a duplicate provider call", async (t) => {
  let started;
  const providerStarted = new Promise((resolve) => {
    started = resolve;
  });
  let finishTranscription;
  let calls = 0;
  const context = await createAudioTestContext(t, {
    audioTranscriber: {
      transcribe() {
        calls += 1;
        started();
        return new Promise((resolve) => {
          finishTranscription = resolve;
        });
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;
  const firstRequest = transcribeAudio(context, audioNote.id);
  await providerStarted;

  const duplicate = await transcribeAudio(context, audioNote.id);
  const duplicateBody = await duplicate.json();
  assert.equal(duplicate.status, 409);
  assert.equal(duplicateBody.code, "TRANSCRIPTION_IN_PROGRESS");
  assert.equal(calls, 1);

  finishTranscription({
    transcript: "Synthetic transcript.",
    metadata: { provider: "google-gemini", model: "test-model" }
  });
  assert.equal((await firstRequest).status, 200);
});

test("timed-out transcription stays fenced until the original provider call settles", async (t) => {
  let releaseTimedOutCall;
  let calls = 0;
  const context = await createAudioTestContext(t, {
    audioTranscriptionTimeoutMs: 15,
    audioTranscriber: {
      transcribe() {
        calls += 1;
        if (calls === 1) {
          return new Promise((resolve) => {
            releaseTimedOutCall = resolve;
          });
        }
        return Promise.resolve({
          transcript: "Retry transcript.",
          metadata: { provider: "google-gemini", model: "test-model" }
        });
      }
    }
  });
  const uploadResponse = await uploadAudio(context, {
    filename: "interview.mp3",
    mimeType: "audio/mpeg"
  });
  const { audioNote } = (await uploadResponse.json()).data;
  const first = await transcribeAudio(context, audioNote.id);
  const firstBody = await first.json();
  assert.equal(first.status, 504);
  assert.equal(firstBody.code, "TRANSCRIPTION_TIMEOUT");
  assert.equal(context.audioNotes[0].transcriptionStatus, "FAILED");

  const duplicate = await transcribeAudio(context, audioNote.id);
  assert.equal(duplicate.status, 409);
  assert.equal(calls, 1);

  releaseTimedOutCall({
    transcript: "Late transcript.",
    metadata: { provider: "google-gemini", model: "test-model" }
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(context.audioNotes[0].transcriptionStatus, "FAILED");
  assert.equal(context.audioNotes[0].transcript, null);

  const retry = await transcribeAudio(context, audioNote.id);
  assert.equal(retry.status, 200);
  assert.equal(calls, 2);
  assert.equal(context.audioNotes[0].transcript, "Retry transcript.");
});
