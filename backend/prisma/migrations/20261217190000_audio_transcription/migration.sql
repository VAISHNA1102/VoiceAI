-- CreateEnum
CREATE TYPE "AudioTranscriptionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- AlterTable
ALTER TABLE "AudioNote" ADD COLUMN     "transcribedAt" TIMESTAMP(3),
ADD COLUMN     "transcript" TEXT,
ADD COLUMN     "transcriptionErrorCode" TEXT,
ADD COLUMN     "transcriptionModel" TEXT,
ADD COLUMN     "transcriptionProvider" TEXT,
ADD COLUMN     "transcriptionRunId" TEXT,
ADD COLUMN     "transcriptionStartedAt" TIMESTAMP(3),
ADD COLUMN     "transcriptionStatus" "AudioTranscriptionStatus" NOT NULL DEFAULT 'PENDING';
