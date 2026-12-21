CREATE TYPE "InterviewExtractionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

ALTER TABLE "Assessment"
ADD COLUMN "hrFeedback" TEXT,
ADD COLUMN "overallRating" INTEGER,
ADD COLUMN "ratingReason" TEXT;

ALTER TABLE "AssessmentQuestion"
ADD COLUMN "answerText" TEXT,
ADD COLUMN "questionAskedText" TEXT;

CREATE TABLE "InterviewExtraction" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "audioNoteId" TEXT NOT NULL,
    "status" "InterviewExtractionStatus" NOT NULL DEFAULT 'PENDING',
    "proposedCandidateDetails" JSONB,
    "proposedAnswers" JSONB,
    "proposedHrFeedback" TEXT,
    "proposedHrFeedbackEvidence" TEXT,
    "proposedOverallRating" INTEGER,
    "proposedRatingReason" TEXT,
    "proposedRatingEvidence" TEXT,
    "reviewedCandidateDetails" JSONB,
    "reviewedAnswers" JSONB,
    "reviewedHrFeedback" TEXT,
    "reviewedHrFeedbackEvidence" TEXT,
    "reviewedOverallRating" INTEGER,
    "reviewedRatingReason" TEXT,
    "reviewedRatingEvidence" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "extractionStartedAt" TIMESTAMP(3),
    "extractedAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "runId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "confirmedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewExtraction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InterviewExtraction_audioNoteId_key"
ON "InterviewExtraction"("audioNoteId");

CREATE INDEX "InterviewExtraction_candidateId_assessmentId_createdAt_idx"
ON "InterviewExtraction"("candidateId", "assessmentId", "createdAt");

CREATE INDEX "InterviewExtraction_status_idx"
ON "InterviewExtraction"("status");

CREATE INDEX "InterviewExtraction_reviewedById_idx"
ON "InterviewExtraction"("reviewedById");

CREATE INDEX "InterviewExtraction_confirmedById_idx"
ON "InterviewExtraction"("confirmedById");

ALTER TABLE "InterviewExtraction"
ADD CONSTRAINT "InterviewExtraction_candidateId_fkey"
FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InterviewExtraction"
ADD CONSTRAINT "InterviewExtraction_assessmentId_fkey"
FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InterviewExtraction"
ADD CONSTRAINT "InterviewExtraction_audioNoteId_fkey"
FOREIGN KEY ("audioNoteId") REFERENCES "AudioNote"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "InterviewExtraction"
ADD CONSTRAINT "InterviewExtraction_reviewedById_fkey"
FOREIGN KEY ("reviewedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "InterviewExtraction"
ADD CONSTRAINT "InterviewExtraction_confirmedById_fkey"
FOREIGN KEY ("confirmedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
