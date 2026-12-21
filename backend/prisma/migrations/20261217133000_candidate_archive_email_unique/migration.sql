-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_email_key" ON "Candidate"("email");

-- CreateIndex
CREATE INDEX "Candidate_archivedAt_idx" ON "Candidate"("archivedAt");
