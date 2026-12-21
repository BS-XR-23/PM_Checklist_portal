-- Code review report: uploaded BS23 code review checklists, and the written
-- reason a release goes out with failed Required checks. A new table and one
-- optional column; nothing existing changes.

-- AlterTable
ALTER TABLE "Release" ADD COLUMN     "codeReviewReason" JSONB;

-- CreateTable
CREATE TABLE "CodeReview" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "releaseId" TEXT,
    "fileId" TEXT,
    "pullRequest" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "participants" TEXT NOT NULL,
    "reviewType" TEXT NOT NULL,
    "reviewedOn" DATE,
    "prKey" TEXT NOT NULL,
    "checks" JSONB NOT NULL,
    "uploadedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodeReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CodeReview_fileId_key" ON "CodeReview"("fileId");

-- CreateIndex
CREATE INDEX "CodeReview_projectId_prKey_idx" ON "CodeReview"("projectId", "prKey");

-- CreateIndex
CREATE INDEX "CodeReview_releaseId_idx" ON "CodeReview"("releaseId");

-- AddForeignKey
ALTER TABLE "CodeReview" ADD CONSTRAINT "CodeReview_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodeReview" ADD CONSTRAINT "CodeReview_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "Release"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodeReview" ADD CONSTRAINT "CodeReview_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "EvidenceFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

