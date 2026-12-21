CREATE TYPE "CandidateActivityEventType" AS ENUM (
    'CANDIDATE_CREATED',
    'CANDIDATE_UPDATED',
    'CANDIDATE_STATUS_CHANGED',
    'RESUME_UPLOADED',
    'RESUME_REPLACED',
    'RESUME_PARSING_COMPLETED',
    'RESUME_REVIEW_SAVED',
    'RESUME_CONFIRMED',
    'QUESTION_SET_GENERATED',
    'QUESTION_SET_UPDATED',
    'SCREENING_QUESTION_DELETED',
    'ASSESSMENT_CREATED',
    'ASSESSMENT_QUESTION_STATUS_CHANGED',
    'AUDIO_UPLOADED',
    'TRANSCRIPTION_COMPLETED',
    'INTERVIEW_EXTRACTION_COMPLETED',
    'INTERVIEW_REVIEW_SAVED',
    'INTERVIEW_REVIEW_CONFIRMED'
);

CREATE TYPE "CandidateActivityActorType" AS ENUM ('USER', 'SYSTEM');

CREATE TABLE "CandidateActivity" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "eventType" "CandidateActivityEventType" NOT NULL,
    "description" TEXT NOT NULL,
    "actorType" "CandidateActivityActorType" NOT NULL,
    "actorUserId" TEXT,
    "actorName" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CandidateActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CandidateActivity_candidateId_createdAt_idx"
ON "CandidateActivity"("candidateId", "createdAt");

CREATE INDEX "CandidateActivity_actorUserId_idx"
ON "CandidateActivity"("actorUserId");

ALTER TABLE "CandidateActivity"
ADD CONSTRAINT "CandidateActivity_candidateId_fkey"
FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CandidateActivity"
ADD CONSTRAINT "CandidateActivity_actorUserId_fkey"
FOREIGN KEY ("actorUserId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
