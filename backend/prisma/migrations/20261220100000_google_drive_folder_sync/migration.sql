CREATE TYPE "DriveFolderImportStatus" AS ENUM ('PROCESSING', 'SUCCEEDED', 'FAILED');

CREATE TABLE "DriveFolderConnection" (
    "id" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "folderUrl" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "resourceKey" TEXT,
    "syncStartedAt" TIMESTAMP(3),
    "lastSyncCompletedAt" TIMESTAMP(3),
    "lastSuccessfulSyncAt" TIMESTAMP(3),
    "lastSyncResult" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DriveFolderConnection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DriveFolderFile" (
    "id" TEXT NOT NULL,
    "folderConnectionId" TEXT NOT NULL,
    "driveFileId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" "DriveFolderImportStatus" NOT NULL DEFAULT 'PROCESSING',
    "candidateId" TEXT,
    "resumeId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "processingStartedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DriveFolderFile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DriveFolderConnection_folderId_key"
    ON "DriveFolderConnection"("folderId");
CREATE INDEX "DriveFolderConnection_syncStartedAt_idx"
    ON "DriveFolderConnection"("syncStartedAt");
CREATE UNIQUE INDEX "DriveFolderFile_driveFileId_key"
    ON "DriveFolderFile"("driveFileId");
CREATE UNIQUE INDEX "DriveFolderFile_resumeId_key"
    ON "DriveFolderFile"("resumeId");
CREATE INDEX "DriveFolderFile_folderConnectionId_status_idx"
    ON "DriveFolderFile"("folderConnectionId", "status");
CREATE INDEX "DriveFolderFile_status_processingStartedAt_idx"
    ON "DriveFolderFile"("status", "processingStartedAt");

ALTER TABLE "DriveFolderFile"
    ADD CONSTRAINT "DriveFolderFile_folderConnectionId_fkey"
    FOREIGN KEY ("folderConnectionId") REFERENCES "DriveFolderConnection"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DriveFolderFile"
    ADD CONSTRAINT "DriveFolderFile_candidateId_fkey"
    FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DriveFolderFile"
    ADD CONSTRAINT "DriveFolderFile_resumeId_fkey"
    FOREIGN KEY ("resumeId") REFERENCES "Resume"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
