-- CreateEnum
CREATE TYPE "InterviewQuestionCategory" AS ENUM ('EXPERIENCE', 'TECHNICAL_FUNCTIONAL_SKILLS', 'PROJECT_DEPTH', 'PROBLEM_SOLVING', 'COMMUNICATION', 'ROLE_FIT', 'CLARIFICATION');

-- CreateEnum
CREATE TYPE "InterviewQuestionSourceType" AS ENUM ('RESUME', 'ROLE', 'MANUAL');

-- CreateTable
CREATE TABLE "InterviewQuestionSet" (
    "id" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "resumeProfileId" TEXT NOT NULL,
    "jobTitle" TEXT NOT NULL,
    "department" TEXT,
    "jobDescription" TEXT,
    "roleRequirements" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "generatorVersion" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewQuestionSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InterviewQuestion" (
    "id" TEXT NOT NULL,
    "questionSetId" TEXT NOT NULL,
    "generatedQuestionText" TEXT,
    "questionText" TEXT NOT NULL,
    "category" "InterviewQuestionCategory" NOT NULL,
    "rationale" TEXT NOT NULL,
    "sourceType" "InterviewQuestionSourceType" NOT NULL,
    "sourceEvidence" TEXT,
    "displayOrder" INTEGER NOT NULL,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "editedAt" TIMESTAMP(3),
    "editedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InterviewQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InterviewQuestionSet_candidateId_createdAt_idx" ON "InterviewQuestionSet"("candidateId", "createdAt");

-- CreateIndex
CREATE INDEX "InterviewQuestionSet_resumeProfileId_idx" ON "InterviewQuestionSet"("resumeProfileId");

-- CreateIndex
CREATE INDEX "InterviewQuestionSet_createdById_idx" ON "InterviewQuestionSet"("createdById");

-- CreateIndex
CREATE INDEX "InterviewQuestion_questionSetId_selected_idx" ON "InterviewQuestion"("questionSetId", "selected");

-- CreateIndex
CREATE INDEX "InterviewQuestion_createdById_idx" ON "InterviewQuestion"("createdById");

-- CreateIndex
CREATE INDEX "InterviewQuestion_editedById_idx" ON "InterviewQuestion"("editedById");

-- CreateIndex
CREATE UNIQUE INDEX "InterviewQuestion_questionSetId_displayOrder_key" ON "InterviewQuestion"("questionSetId", "displayOrder");

-- AddForeignKey
ALTER TABLE "InterviewQuestionSet" ADD CONSTRAINT "InterviewQuestionSet_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewQuestionSet" ADD CONSTRAINT "InterviewQuestionSet_resumeProfileId_fkey" FOREIGN KEY ("resumeProfileId") REFERENCES "ResumeProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewQuestionSet" ADD CONSTRAINT "InterviewQuestionSet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewQuestion" ADD CONSTRAINT "InterviewQuestion_questionSetId_fkey" FOREIGN KEY ("questionSetId") REFERENCES "InterviewQuestionSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewQuestion" ADD CONSTRAINT "InterviewQuestion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InterviewQuestion" ADD CONSTRAINT "InterviewQuestion_editedById_fkey" FOREIGN KEY ("editedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
