-- CreateEnum
CREATE TYPE "ResumeProfileProcessingStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ResumeProfileReviewStatus" AS ENUM ('NOT_STARTED', 'IN_REVIEW', 'CONFIRMED');

-- CreateTable
CREATE TABLE "ResumeProfile" (
    "id" TEXT NOT NULL,
    "resumeId" TEXT NOT NULL,
    "processingStatus" "ResumeProfileProcessingStatus" NOT NULL DEFAULT 'PENDING',
    "reviewStatus" "ResumeProfileReviewStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "proposedProfile" JSONB,
    "reviewedProfile" JSONB,
    "provider" TEXT,
    "model" TEXT,
    "parserVersion" TEXT,
    "schemaVersion" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "processingStartedAt" TIMESTAMP(3),
    "processedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResumeProfile_resumeId_key" ON "ResumeProfile"("resumeId");

-- CreateIndex
CREATE INDEX "ResumeProfile_processingStatus_idx" ON "ResumeProfile"("processingStatus");

-- CreateIndex
CREATE INDEX "ResumeProfile_reviewStatus_idx" ON "ResumeProfile"("reviewStatus");

-- AddForeignKey
ALTER TABLE "ResumeProfile" ADD CONSTRAINT "ResumeProfile_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeProfile" ADD CONSTRAINT "ResumeProfile_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResumeProfile" ADD CONSTRAINT "ResumeProfile_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
