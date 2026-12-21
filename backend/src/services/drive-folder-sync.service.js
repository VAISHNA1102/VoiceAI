const { MAX_RESUME_SIZE } = require("../middleware/resume-upload");

const STALE_LOCK_MS = 30 * 60 * 1000;
const GENERIC_FILE_ERROR =
  "This file could not be imported. Confirm it is an accessible PDF or DOCX resume and try again.";
const FOLDER_ACCESS_ERROR =
  "The folder cannot be accessed or listed. Share it with the configured Google service account as a Viewer, then try again.";

function isDuplicateKeyError(error) {
  return error && error.code === "P2002";
}

function getPublicError(error) {
  if (typeof error?.publicMessage === "string") {
    return error.publicMessage;
  }
  if (error?.code === "CANDIDATE_DUPLICATE") {
    return "A candidate with the same email address or contact details already exists.";
  }
  return GENERIC_FILE_ERROR;
}

function getFileTypeErrorMessage(error) {
  if (error?.code === "DRIVE_FILE_UNSUPPORTED"
      || error?.code === "DRIVE_FILE_INVALID_CONTENT") {
    return "Unsupported or invalid resume format. Only PDF and DOCX resumes are supported.";
  }
  if (error?.code === "DRIVE_FILE_TOO_LARGE") {
    return `Resume exceeds the ${Math.floor(MAX_RESUME_SIZE / (1024 * 1024))} MB size limit.`;
  }
  return getPublicError(error);
}

function createDriveFolderSyncService({
  prismaClient,
  driveFolderClient,
  candidateService,
  resumeService
}) {
  function presentConnection(connection) {
    if (!connection) return null;
    const {
      resourceKey,
      folderUrl,
      ...safeConnection
    } = connection;
    return safeConnection;
  }

  async function getFileRecord(driveFileId) {
    return prismaClient.driveFolderFile.findUnique({
      where: { driveFileId }
    });
  }

  async function claimFile(connection, file) {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
    let existing = await getFileRecord(file.id);

    if (!existing) {
      try {
        const created = await prismaClient.driveFolderFile.create({
          data: {
            folderConnectionId: connection.id,
            driveFileId: file.id,
            fileName: file.name || "Unnamed Drive file",
            status: "PROCESSING",
            attemptCount: 1,
            processingStartedAt: now
          }
        });
        return { claimed: true, record: created };
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        existing = await getFileRecord(file.id);
        if (!existing) throw error;
      }
    }

    if (existing.status === "SUCCEEDED") {
      return { claimed: false, record: existing, reason: "Already imported" };
    }
    if (
      existing.status === "PROCESSING"
      && existing.processingStartedAt
      && existing.processingStartedAt > staleBefore
    ) {
      return { claimed: false, record: existing, reason: "Already being processed" };
    }

    const where = {
      id: existing.id,
      ...(existing.status === "FAILED"
        ? { status: "FAILED" }
        : {
          status: "PROCESSING",
          OR: [
            { processingStartedAt: null },
            { processingStartedAt: { lte: staleBefore } }
          ]
        })
    };
    const claimed = await prismaClient.driveFolderFile.updateMany({
      where,
      data: {
        folderConnectionId: connection.id,
        fileName: file.name || existing.fileName,
        status: "PROCESSING",
        processingStartedAt: now,
        attemptCount: { increment: 1 },
        lastError: null
      }
    });
    if (claimed.count !== 1) {
      return { claimed: false, record: existing, reason: "Already being processed" };
    }
    return {
      claimed: true,
      record: await getFileRecord(file.id)
    };
  }

  async function markFileFailed(recordId, error) {
    await prismaClient.driveFolderFile.updateMany({
      where: { id: recordId, status: "PROCESSING" },
      data: {
        status: "FAILED",
        processingStartedAt: null,
        lastError: getFileTypeErrorMessage(error)
      }
    });
  }

  async function updateTrackedFile(transaction, record, data) {
    const update = await transaction.driveFolderFile.updateMany({
      where: { id: record.id, status: "PROCESSING" },
      data: {
        ...data,
        processingStartedAt: null,
        lastError: null
      }
    });
    if (update.count !== 1) {
      const error = new Error("Drive file import state changed during processing");
      error.code = "DRIVE_IMPORT_STATE_CHANGED";
      throw error;
    }
  }

  async function processFile(connection, file, actor, result) {
    if (file.mimeType === "application/vnd.google-apps.folder") return;

    let claim;
    try {
      claim = await claimFile(connection, file);
    } catch (error) {
      result.failed += 1;
      result.files.push({
        fileName: file.name || "Unnamed Drive file",
        status: "failed",
        message: getFileTypeErrorMessage(error)
      });
      return;
    }

    if (!claim.claimed) {
      result.skipped += 1;
      result.files.push({
        fileName: file.name || claim.record.fileName,
        status: "skipped",
        message: claim.reason
      });
      return;
    }

    try {
      const resumeFile = await driveFolderClient.downloadResume(
        file,
        connection.folderId,
        connection.resourceKey
      );
      if (!Buffer.isBuffer(resumeFile.buffer)
          || resumeFile.buffer.length === 0
          || resumeFile.buffer.length > MAX_RESUME_SIZE) {
        const error = new Error("Invalid resume size");
        error.code = "DRIVE_FILE_TOO_LARGE";
        error.publicMessage = "Resume files must be non-empty and 5 MB or smaller.";
        throw error;
      }

      const details = await resumeService.previewResumeFile(resumeFile);
      let candidate;
      if (claim.record.candidateId) {
        candidate = await prismaClient.candidate.findUnique({
          where: { id: claim.record.candidateId }
        });
        if (!candidate) {
          const error = new Error("Previously created candidate is unavailable");
          error.publicMessage = "The candidate previously created for this file is unavailable.";
          throw error;
        }
      } else {
        candidate = await candidateService.createCandidate(
          {
            fullName: details.fullName || "",
            email: details.email || null,
            phone: details.phone || null
          },
          actor?.id || null,
          actor || null,
          (transaction, createdCandidate) => updateTrackedFile(
            transaction,
            claim.record,
            { candidateId: createdCandidate.id }
          )
        );
      }

      const resume = await resumeService.uploadResume({
        candidateId: candidate.id,
        file: resumeFile,
        actor: actor || null,
        onResumePersisted: (transaction, createdResume) => updateTrackedFile(
          transaction,
          claim.record,
          {
            candidateId: candidate.id,
            resumeId: createdResume.id,
            status: "SUCCEEDED"
          }
        )
      });
      if (!resume) {
        const error = new Error("Candidate is unavailable");
        error.publicMessage = "The candidate could not be associated with this resume.";
        throw error;
      }

      result.imported += 1;
      result.files.push({
        fileName: file.name || resumeFile.originalname,
        status: "imported",
        candidateId: candidate.id,
        candidateName: details.fullName || ""
      });
    } catch (error) {
      await markFileFailed(claim.record.id, error);
      result.failed += 1;
      result.files.push({
        fileName: file.name || claim.record.fileName,
        status: "failed",
        message: getFileTypeErrorMessage(error)
      });
    }
  }

  async function getConnection(id) {
    return prismaClient.driveFolderConnection.findUnique({ where: { id } });
  }

  async function syncConnection(id, actor = null, knownFiles) {
    const existingConnection = await getConnection(id);
    if (!existingConnection) {
      const error = new Error("Drive folder connection not found.");
      error.statusCode = 404;
      error.code = "DRIVE_FOLDER_NOT_FOUND";
      error.publicMessage = error.message;
      throw error;
    }

    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_LOCK_MS);
    const lock = await prismaClient.driveFolderConnection.updateMany({
      where: {
        id,
        OR: [
          { syncStartedAt: null },
          { syncStartedAt: { lte: staleBefore } }
        ]
      },
      data: { syncStartedAt: now }
    });
    if (lock.count !== 1) {
      const error = new Error("A sync is already running for this folder.");
      error.statusCode = 409;
      error.code = "DRIVE_FOLDER_SYNC_IN_PROGRESS";
      error.publicMessage = error.message;
      throw error;
    }

    const result = {
      imported: 0,
      skipped: 0,
      failed: 0,
      files: []
    };
    let listSucceeded = false;
    let topLevelError = null;
    try {
      const connection = existingConnection;
      let files = knownFiles;
      if (!files) {
        files = await driveFolderClient.listFiles(
          connection.folderId,
          connection.resourceKey
        );
      }
      listSucceeded = true;
      for (const file of files) {
        await processFile(connection, file, actor, result);
      }
    } catch (error) {
      topLevelError = error;
      result.failed += 1;
      result.files.push({
        fileName: "Drive folder",
        status: "failed",
        message: error.publicMessage || FOLDER_ACCESS_ERROR
      });
    }

    const completedAt = new Date();
    const connection = await prismaClient.driveFolderConnection.update({
      where: { id },
      data: {
        syncStartedAt: null,
        lastSyncCompletedAt: completedAt,
        ...(listSucceeded ? { lastSuccessfulSyncAt: completedAt } : {}),
        lastSyncResult: result
      }
    });
    return {
      connection: presentConnection(connection),
      result,
      ...(topLevelError ? { error: topLevelError.publicMessage || FOLDER_ACCESS_ERROR } : {})
    };
  }

  return {
    async getStatus() {
      const connections = await prismaClient.driveFolderConnection.findMany({
        orderBy: { createdAt: "desc" }
      });
      return {
        configured: driveFolderClient.isConfigured(),
        sharingEmail: driveFolderClient.getConfiguredServiceAccountEmail(),
        connections: connections.map(presentConnection)
      };
    },

    async connectFolder(folderUrl, actor) {
      const { folderId, resourceKey } = driveFolderClient.parseFolderUrl(folderUrl);
      const { folder, files } = await driveFolderClient.validateFolder(
        folderId,
        resourceKey
      );
      const connection = await prismaClient.driveFolderConnection.upsert({
        where: { folderId },
        create: {
          folderId,
          folderUrl,
          folderName: folder.name,
          resourceKey: resourceKey || null
        },
        update: {
          folderUrl,
          folderName: folder.name,
          resourceKey: resourceKey || null
        }
      });
      const sync = await syncConnection(connection.id, actor, files);
      return sync;
    },

    syncConnection,

    async syncAllConnections() {
      const connections = await prismaClient.driveFolderConnection.findMany({
        select: { id: true },
        orderBy: { createdAt: "asc" }
      });
      const results = [];
      for (const connection of connections) {
        try {
          results.push(await syncConnection(connection.id));
        } catch (error) {
          results.push({
            connectionId: connection.id,
            error: error.publicMessage || "Folder synchronization failed."
          });
        }
      }
      return results;
    }
  };
}

module.exports = createDriveFolderSyncService;
