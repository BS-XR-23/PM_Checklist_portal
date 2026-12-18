-- Roadmap P1.1: a Client record that projects and presales deals point at.
-- Their `client` text stays as it is (reports and exports read it); the
-- portal keeps it in step with the record from now on (lib/clients.ts).

-- CreateTable
CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "industry" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientContact" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientContact_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Project" ADD COLUMN "clientId" TEXT;
ALTER TABLE "PresalesProject" ADD COLUMN "clientId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Client_nameKey_key" ON "Client"("nameKey");
CREATE INDEX "ClientContact_clientId_idx" ON "ClientContact"("clientId");
CREATE INDEX "Project_clientId_idx" ON "Project"("clientId");
CREATE INDEX "PresalesProject_clientId_idx" ON "PresalesProject"("clientId");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PresalesProject" ADD CONSTRAINT "PresalesProject_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClientContact" ADD CONSTRAINT "ClientContact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "Client" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ClientContact" ENABLE ROW LEVEL SECURITY;

-- Backfill: one Client per distinct name, ignoring case and extra spaces
-- (the key is lib/client-core.ts clientNameKey). The record takes the
-- spelling used most often. Names that differ in more than that ("Acme" and
-- "ACME Ltd") become separate records for an Admin to merge. Deleted
-- projects and deals count too, so restoring one keeps its client.
WITH named AS (
    SELECT btrim(regexp_replace("client", '\s+', ' ', 'g')) AS name, NULL::text AS industry FROM "Project"
    UNION ALL
    SELECT btrim(regexp_replace("client", '\s+', ' ', 'g')), NULLIF(btrim("industry"), '') FROM "PresalesProject"
),
spellings AS (
    SELECT lower(name) AS key, name, count(*) AS uses
    FROM named WHERE name IS NOT NULL AND name <> ''
    GROUP BY 1, 2
),
picked AS (
    SELECT DISTINCT ON (key) key, name FROM spellings ORDER BY key, uses DESC, name
),
industries AS (
    -- Only when the client's deals agree on one industry.
    SELECT lower(name) AS key, min(industry) AS industry
    FROM named WHERE name IS NOT NULL AND name <> '' AND industry IS NOT NULL
    GROUP BY 1 HAVING count(DISTINCT lower(industry)) = 1
)
INSERT INTO "Client" ("id", "name", "nameKey", "industry", "updatedAt")
SELECT 'cl' || substr(md5(p.key), 1, 23), p.name, p.key, i.industry, CURRENT_TIMESTAMP
FROM picked p LEFT JOIN industries i ON i.key = p.key;

UPDATE "Project" t SET "clientId" = c."id"
FROM "Client" c WHERE c."nameKey" = lower(btrim(regexp_replace(t."client", '\s+', ' ', 'g')));

UPDATE "PresalesProject" t SET "clientId" = c."id"
FROM "Client" c WHERE c."nameKey" = lower(btrim(regexp_replace(t."client", '\s+', ' ', 'g')));
