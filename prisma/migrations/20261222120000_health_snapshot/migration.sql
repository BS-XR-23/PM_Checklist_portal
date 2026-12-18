-- Weekly health snapshots (roadmap P1.4): one row per active project per week.
CREATE TYPE "HealthRag" AS ENUM ('RED', 'AMBER', 'GREEN', 'NONE');

CREATE TABLE "HealthSnapshot" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "weekOf" DATE NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rag" "HealthRag" NOT NULL,
    "reasons" TEXT[],
    "stage" TEXT NOT NULL,
    "spi" DOUBLE PRECISION,
    "effortIndex" DOUBLE PRECISION,
    "governancePct" DOUBLE PRECISION NOT NULL,
    "deliveryPct" DOUBLE PRECISION,
    "openHighRisks" INTEGER NOT NULL,
    "overdueMilestones" INTEGER NOT NULL,
    "overdueDependencies" INTEGER NOT NULL,
    "overdueChecklistItems" INTEGER NOT NULL,

    CONSTRAINT "HealthSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HealthSnapshot_weekOf_idx" ON "HealthSnapshot"("weekOf");

CREATE UNIQUE INDEX "HealthSnapshot_projectId_weekOf_key" ON "HealthSnapshot"("projectId", "weekOf");

ALTER TABLE "HealthSnapshot" ADD CONSTRAINT "HealthSnapshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "HealthSnapshot" ENABLE ROW LEVEL SECURITY;
