-- CreateTable
CREATE TABLE "AudioNote" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "uploadedById" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AudioNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AudioNote_storageKey_key" ON "AudioNote"("storageKey");

-- CreateIndex
CREATE INDEX "AudioNote_assessmentId_uploadedAt_idx" ON "AudioNote"("assessmentId", "uploadedAt");

-- CreateIndex
CREATE INDEX "AudioNote_uploadedById_idx" ON "AudioNote"("uploadedById");

-- AddForeignKey
ALTER TABLE "AudioNote" ADD CONSTRAINT "AudioNote_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AudioNote" ADD CONSTRAINT "AudioNote_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
