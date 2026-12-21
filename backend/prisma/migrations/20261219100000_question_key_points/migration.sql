ALTER TABLE "InterviewQuestion"
ADD COLUMN "keyPointsToListenFor" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "AssessmentQuestion"
ADD COLUMN "keyPointsToListenFor" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
