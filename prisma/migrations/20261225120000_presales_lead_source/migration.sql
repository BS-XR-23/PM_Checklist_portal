-- Roadmap P2.5: a presales lead can start from a change request or a closed
-- project and links back to it. Both columns are nullable and kept when the
-- source is deleted (SET NULL), so existing deals are untouched.

-- AlterTable
ALTER TABLE "PresalesProject" ADD COLUMN     "sourceChangeRequestId" TEXT,
ADD COLUMN     "sourceProjectId" TEXT;

-- CreateIndex
CREATE INDEX "PresalesProject_sourceProjectId_idx" ON "PresalesProject"("sourceProjectId");

-- CreateIndex
CREATE INDEX "PresalesProject_sourceChangeRequestId_idx" ON "PresalesProject"("sourceChangeRequestId");

-- AddForeignKey
ALTER TABLE "PresalesProject" ADD CONSTRAINT "PresalesProject_sourceProjectId_fkey" FOREIGN KEY ("sourceProjectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PresalesProject" ADD CONSTRAINT "PresalesProject_sourceChangeRequestId_fkey" FOREIGN KEY ("sourceChangeRequestId") REFERENCES "ChangeRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
