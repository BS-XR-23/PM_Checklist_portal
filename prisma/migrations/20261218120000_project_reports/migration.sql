-- Step D: sprint goals, and stored sprint / UAT / CPI reports.
ALTER TABLE "Sprint" ADD COLUMN "goal" TEXT;

CREATE TABLE "ProjectReport" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sprintId" TEXT,
    "releaseId" TEXT,
    "data" JSONB NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'manual',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectReport_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProjectReport_projectId_kind_createdAt_idx" ON "ProjectReport"("projectId", "kind", "createdAt");

ALTER TABLE "ProjectReport" ADD CONSTRAINT "ProjectReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "ProjectReport" ENABLE ROW LEVEL SECURITY;
