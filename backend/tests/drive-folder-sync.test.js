const assert = require("node:assert/strict");
const test = require("node:test");
const createDriveFolderSyncService =
  require("../src/services/drive-folder-sync.service");
const {
  getSyncInterval,
  startDriveFolderSyncScheduler
} = require("../src/services/drive-folder-sync-scheduler");

function createHarness({
  files = [],
  downloadResume = async () => ({
    buffer: Buffer.from("%PDF-1.7\nresume"),
    originalname: "resume.pdf",
    resumeFileType: "PDF"
  }),
  failUploads = 0,
  listFiles = async () => files
} = {}) {
  const connection = {
    id: "connection-1",
    folderId: "folder-id-12345",
    folderUrl: "https://drive.google.com/drive/folders/folder-id-12345",
    folderName: "Resumes",
    resourceKey: null,
    syncStartedAt: null,
    lastSyncCompletedAt: null,
    lastSuccessfulSyncAt: null,
    lastSyncResult: null,
    createdAt: new Date()
  };
  const connections = new Map([[connection.id, connection]]);
  const fileRecords = new Map();
  const candidates = new Map();
  const resumes = new Map();
  let nextRecordId = 0;
  let nextCandidateId = 0;
  let nextResumeId = 0;
  let uploadFailuresRemaining = failUploads;
  let candidateCreateCount = 0;

  function matchesValue(value, condition) {
    if (condition === null) return value === null || value === undefined;
    if (condition instanceof Date) return value?.getTime() === condition.getTime();
    if (condition && typeof condition === "object") {
      if (Object.hasOwn(condition, "lte")) {
        return value instanceof Date && value <= condition.lte;
      }
      if (Object.hasOwn(condition, "increment")) return true;
      return true;
    }
    return value === condition;
  }

  function matchesWhere(record, where) {
    return Object.entries(where).every(([key, condition]) => {
      if (key === "OR") return condition.some((part) => matchesWhere(record, part));
      return matchesValue(record[key], condition);
    });
  }

  function applyData(record, data) {
    for (const [key, value] of Object.entries(data)) {
      if (value && typeof value === "object" && Object.hasOwn(value, "increment")) {
        record[key] = (record[key] || 0) + value.increment;
      } else {
        record[key] = value;
      }
    }
    return record;
  }

  const prismaClient = {
    driveFolderConnection: {
      async findUnique({ where }) {
        return connections.get(where.id) || null;
      },
      async findMany() {
        return [...connections.values()];
      },
      async upsert({ where, create, update }) {
        const existing = [...connections.values()]
          .find((item) => item.folderId === where.folderId);
        if (existing) return applyData(existing, update);
        const created = { ...create, id: connection.id, createdAt: new Date() };
        connections.set(created.id, created);
        return created;
      },
      async updateMany({ where, data }) {
        const record = connections.get(where.id);
        if (!record || !matchesWhere(record, where)) return { count: 0 };
        applyData(record, data);
        return { count: 1 };
      },
      async update({ where, data }) {
        const record = connections.get(where.id);
        if (!record) throw new Error("Missing connection");
        return applyData(record, data);
      }
    },
    driveFolderFile: {
      async findUnique({ where }) {
        return [...fileRecords.values()]
          .find((record) => record.driveFileId === where.driveFileId) || null;
      },
      async create({ data }) {
        if ([...fileRecords.values()].some((record) => record.driveFileId === data.driveFileId)) {
          const error = new Error("Unique file ID");
          error.code = "P2002";
          throw error;
        }
        const record = {
          ...data,
          id: `record-${++nextRecordId}`,
          candidateId: null,
          resumeId: null,
          lastError: null
        };
        fileRecords.set(record.id, record);
        return record;
      },
      async updateMany({ where, data }) {
        const record = fileRecords.get(where.id);
        if (!record || !matchesWhere(record, where)) return { count: 0 };
        applyData(record, data);
        return { count: 1 };
      }
    },
    candidate: {
      async findUnique({ where }) {
        return candidates.get(where.id) || null;
      }
    },
    async $transaction(callback) {
      return callback({
        driveFolderFile: this.driveFolderFile,
        candidate: {
          async create({ data }) {
            const candidate = { ...data, id: `candidate-${++nextCandidateId}` };
            candidates.set(candidate.id, candidate);
            return candidate;
          }
        },
        candidateActivity: {
          async create() {
            return {};
          }
        }
      });
    }
  };

  const driveFolderClient = {
    isConfigured: () => true,
    getConfiguredServiceAccountEmail: () => "voiceai@example.test",
    parseFolderUrl: () => ({ folderId: connection.folderId }),
    async validateFolder() {
      return { folder: { id: connection.folderId, name: connection.folderName }, files };
    },
    listFiles,
    downloadResume
  };
  const candidateService = {
    async createCandidate(data, userId, actor, onCandidateCreated) {
      candidateCreateCount += 1;
      return prismaClient.$transaction(async (transaction) => {
        const candidate = await transaction.candidate.create({
          data: { ...data, createdById: userId }
        });
        await onCandidateCreated(transaction, candidate);
        return candidate;
      });
    }
  };
  const resumeService = {
    async previewResumeFile() {
      return {
        fullName: "Taylor Candidate",
        email: "taylor@example.test",
        phone: "555-0101"
      };
    },
    async uploadResume({ candidateId, onResumePersisted }) {
      if (uploadFailuresRemaining > 0) {
        uploadFailuresRemaining -= 1;
        const error = new Error("Resume save failed");
        error.publicMessage = "The resume could not be saved.";
        throw error;
      }
      const resume = { id: `resume-${++nextResumeId}`, candidateId };
      await prismaClient.$transaction((transaction) => (
        onResumePersisted(transaction, resume)
      ));
      resumes.set(resume.id, resume);
      return resume;
    }
  };
  const service = createDriveFolderSyncService({
    prismaClient,
    driveFolderClient,
    candidateService,
    resumeService
  });

  return {
    service,
    connection,
    connections,
    fileRecords,
    candidates,
    resumes,
    get candidateCreateCount() {
      return candidateCreateCount;
    }
  };
}

test("repeated sync imports each Drive file only once", async () => {
  const file = {
    id: "drive-file-12345",
    name: "candidate.pdf",
    mimeType: "application/pdf"
  };
  const harness = createHarness({ files: [file] });

  const first = await harness.service.syncConnection("connection-1");
  const second = await harness.service.syncConnection("connection-1");

  assert.deepEqual(
    { imported: first.result.imported, skipped: first.result.skipped },
    { imported: 1, skipped: 0 }
  );
  assert.deepEqual(
    { imported: second.result.imported, skipped: second.result.skipped },
    { imported: 0, skipped: 1 }
  );
  assert.equal(harness.candidateCreateCount, 1);
  assert.equal(harness.resumes.size, 1);
  assert.equal(harness.fileRecords.size, 1);
});

test("connecting a validated folder immediately imports its listed resumes", async () => {
  const harness = createHarness({
    files: [{
      id: "drive-file-initial-123",
      name: "initial.pdf",
      mimeType: "application/pdf"
    }]
  });

  const connected = await harness.service.connectFolder(
    "https://drive.google.com/drive/folders/folder-id-12345",
    { id: "hr-user", name: "HR" }
  );

  assert.equal(connected.result.imported, 1);
  assert.equal(connected.connection.folderName, "Resumes");
  assert.equal(harness.candidates.size, 1);
  assert.equal(harness.resumes.size, 1);
});

test("concurrent sync requests for one folder cannot process it twice", async () => {
  let markDownloadStarted;
  let finishDownload;
  const downloadStarted = new Promise((resolve) => {
    markDownloadStarted = resolve;
  });
  const downloadPending = new Promise((resolve) => {
    finishDownload = resolve;
  });
  const harness = createHarness({
    files: [{
      id: "drive-file-concurrent-123",
      name: "candidate.pdf",
      mimeType: "application/pdf"
    }],
    downloadResume: async () => {
      markDownloadStarted();
      await downloadPending;
      return {
        buffer: Buffer.from("%PDF-1.7\nresume"),
        originalname: "candidate.pdf",
        resumeFileType: "PDF"
      };
    }
  });

  const firstSync = harness.service.syncConnection("connection-1");
  await downloadStarted;
  await assert.rejects(
    harness.service.syncConnection("connection-1"),
    (error) => error.code === "DRIVE_FOLDER_SYNC_IN_PROGRESS"
  );
  finishDownload();
  const completed = await firstSync;

  assert.equal(completed.result.imported, 1);
  assert.equal(harness.candidateCreateCount, 1);
});

test("a failed file is eligible for retry without duplicating its candidate", async () => {
  let attempts = 0;
  const harness = createHarness({
    files: [{
      id: "drive-file-retry-123",
      name: "retry.pdf",
      mimeType: "application/pdf"
    }],
    downloadResume: async () => {
      attempts += 1;
      if (attempts === 1) {
        const error = new Error("Unreadable");
        error.publicMessage = "The file could not be read.";
        throw error;
      }
      return {
        buffer: Buffer.from("%PDF-1.7\nresume"),
        originalname: "retry.pdf",
        resumeFileType: "PDF"
      };
    }
  });

  const first = await harness.service.syncConnection("connection-1");
  const second = await harness.service.syncConnection("connection-1");

  assert.equal(first.result.failed, 1);
  assert.equal(second.result.imported, 1);
  assert.equal(harness.candidateCreateCount, 1);
  assert.equal(harness.fileRecords.values().next().value.status, "SUCCEEDED");
});

test("a resume persistence failure reuses its already-created candidate on retry", async () => {
  const harness = createHarness({
    files: [{
      id: "drive-file-upload-retry-123",
      name: "retry-upload.pdf",
      mimeType: "application/pdf"
    }],
    failUploads: 1
  });

  const first = await harness.service.syncConnection("connection-1");
  const second = await harness.service.syncConnection("connection-1");

  assert.equal(first.result.failed, 1);
  assert.equal(second.result.imported, 1);
  assert.equal(harness.candidateCreateCount, 1);
  assert.equal(harness.resumes.size, 1);
  const importedFile = harness.fileRecords.values().next().value;
  assert.equal(importedFile.status, "SUCCEEDED");
  assert.ok(importedFile.candidateId);
  assert.ok(importedFile.resumeId);
});

test("one resume failure does not stop other files in a folder", async () => {
  const files = [
    { id: "drive-file-good-123", name: "good.pdf", mimeType: "application/pdf" },
    { id: "drive-file-bad-123", name: "bad.pdf", mimeType: "application/pdf" }
  ];
  const harness = createHarness({
    files,
    downloadResume: async (file) => {
      if (file.id === "drive-file-bad-123") {
        const error = new Error("Unavailable");
        error.publicMessage = "This file is unavailable.";
        throw error;
      }
      return {
        buffer: Buffer.from("%PDF-1.7\nresume"),
        originalname: file.name,
        resumeFileType: "PDF"
      };
    }
  });

  const sync = await harness.service.syncConnection("connection-1");

  assert.equal(sync.result.imported, 1);
  assert.equal(sync.result.failed, 1);
  assert.equal(harness.resumes.size, 1);
  assert.equal(sync.result.files.find((file) => file.fileName === "bad.pdf").status, "failed");
});

test("an inaccessible folder records a failed sync and retains no false success time", async () => {
  const harness = createHarness({
    listFiles: async () => {
      const error = new Error("Denied");
      error.statusCode = 422;
      error.code = "DRIVE_FOLDER_ACCESS_DENIED";
      error.publicMessage = "Share the folder with the service account.";
      throw error;
    }
  });

  const sync = await harness.service.syncConnection("connection-1");

  assert.equal(sync.result.failed, 1);
  assert.match(sync.error, /service account/);
  assert.equal(harness.connection.lastSuccessfulSyncAt, null);
  assert.equal(harness.connection.syncStartedAt, null);
});

test("the sync scheduler runs periodically and can be stopped", async () => {
  let scheduledCallback;
  let scheduledDelay;
  let clearedTimer;
  let calls = 0;
  const timer = { unref() {} };
  const stop = startDriveFolderSyncScheduler({
    syncService: {
      async syncAllConnections() {
        calls += 1;
      }
    },
    intervalMs: 120_000,
    setIntervalImpl(callback, delay) {
      scheduledCallback = callback;
      scheduledDelay = delay;
      return timer;
    },
    clearIntervalImpl(value) {
      clearedTimer = value;
    }
  });

  assert.equal(getSyncInterval({ DRIVE_FOLDER_SYNC_INTERVAL_MS: "120000" }), 120_000);
  assert.equal(scheduledDelay, 120_000);
  scheduledCallback();
  await new Promise((resolve) => setImmediate(resolve));
  stop();

  assert.equal(calls, 1);
  assert.equal(clearedTimer, timer);
});
