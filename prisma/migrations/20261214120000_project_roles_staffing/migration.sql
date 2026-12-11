-- Project roles and the staffing plan (next-release plan, step B).
-- Adds only: a ProjectRole table kept by the Admin, a role on each
-- ProjectEngagement row, and lets a row have no person (an unfilled role).
-- Today's key people and roster rows move onto roles; nothing is deleted
-- (ProjectEngagement.keyRoles and roleOnProject keep their values).

-- AlterTable
ALTER TABLE "ProjectEngagement" ADD COLUMN     "roleId" TEXT,
ALTER COLUMN "personId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "ProjectRole" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "projectTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRole_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRole_key_key" ON "ProjectRole"("key");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRole_name_key" ON "ProjectRole"("name");

-- CreateIndex
CREATE INDEX "ProjectEngagement_roleId_idx" ON "ProjectEngagement"("roleId");

-- AddForeignKey
ALTER TABLE "ProjectEngagement" ADD CONSTRAINT "ProjectEngagement_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "ProjectRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same lockdown as every other table (20261027120000_enable_rls_lockdown).
ALTER TABLE "ProjectRole" ENABLE ROW LEVEL SECURITY;

-- The starting role list. The five checklist owner roles keep the keys that
-- checklist and template items already use (lib/schedule.ts OWNER_ROLES).
INSERT INTO "ProjectRole" ("id", "key", "name", "projectTypes", "order") VALUES
  ('role_delivery_manager', 'DELIVERY_MANAGER', 'Delivery Manager', ARRAY['VR','AR','WEBXR','NON_XR'], 10),
  ('role_project_owner',    'PROJECT_OWNER',    'Project Owner',    ARRAY['VR','AR','WEBXR','NON_XR'], 20),
  ('role_pm',               'PM',               'Project Manager',  ARRAY['VR','AR','WEBXR','NON_XR'], 30),
  ('role_ba',               'BA',               'Business Analyst', ARRAY['VR','AR','WEBXR','NON_XR'], 40),
  ('role_tech_lead',        'TECH_LEAD',        'Tech Lead',        ARRAY['VR','AR','WEBXR','NON_XR'], 50),
  ('role_lead_web',         'LEAD_WEB',         'Lead Web',         ARRAY['WEBXR','NON_XR'],           60),
  ('role_lead_designer',    'LEAD_DESIGNER',    'Lead Designer',    ARRAY['VR','AR','WEBXR','NON_XR'], 70),
  ('role_creative_lead',    'CREATIVE_LEAD',    'Creative Lead',    ARRAY['VR','AR','WEBXR'],          80),
  ('role_qa_lead',          'QA_LEAD',          'QA Lead',          ARRAY['VR','AR','WEBXR','NON_XR'], 90),
  ('role_devops',           'DEVOPS',           'DevOps Engineer',  ARRAY['VR','AR','WEBXR','NON_XR'], 100),
  ('role_developer',        'DEVELOPER',        'Developer',        ARRAY[]::TEXT[],                   110),
  ('role_qa_engineer',      'QA_ENGINEER',      'QA Engineer',      ARRAY[]::TEXT[],                   120),
  ('role_artist_3d',        'ARTIST_3D',        '3D Artist',        ARRAY[]::TEXT[],                   130),
  ('role_ux_designer',      'UX_DESIGNER',      'UX Designer',      ARRAY[]::TEXT[],                   140);

-- Key people: the row's first key role becomes its role...
UPDATE "ProjectEngagement" e
SET "roleId" = r."id"
FROM "ProjectRole" r
WHERE cardinality(e."keyRoles") > 0 AND r."key" = e."keyRoles"[1];

-- ...and each further key role the same person holds gets its own row, with
-- the same dates, so every role stays filled.
INSERT INTO "ProjectEngagement" ("id", "personId", "projectId", "roleId", "roleOnProject", "startDate", "endDate", "createdAt")
SELECT 'stf_' || md5(e."id" || ':' || k.role), e."personId", e."projectId", r."id", r."name", e."startDate", e."endDate", e."createdAt"
FROM "ProjectEngagement" e
CROSS JOIN LATERAL unnest(e."keyRoles") WITH ORDINALITY AS k(role, n)
JOIN "ProjectRole" r ON r."key" = k.role
WHERE k.n > 1;

-- Roster rows: a role whose name matches the free text...
UPDATE "ProjectEngagement" e
SET "roleId" = r."id"
FROM "ProjectRole" r
WHERE e."roleId" IS NULL AND lower(trim(e."roleOnProject")) = lower(r."name");

-- ...else a clear job-title match. Anything else stays as its text until the
-- PM picks a role.
UPDATE "ProjectEngagement" e
SET "roleId" = 'role_' || lower(m.key)
FROM (
  SELECT "id", CASE
    WHEN "roleOnProject" ~* 'business analyst' THEN 'BA'
    WHEN "roleOnProject" ~* '(sqa|qa engineer|test engineer|tester)' THEN 'QA_ENGINEER'
    WHEN "roleOnProject" ~* '3d' THEN 'ARTIST_3D'
    WHEN "roleOnProject" ~* '(2d designer|ui designer|ux|ui/ux)' THEN 'UX_DESIGNER'
    WHEN "roleOnProject" ~* 'devops' THEN 'DEVOPS'
    WHEN "roleOnProject" ~* '(software engineer|developer|programmer)' THEN 'DEVELOPER'
  END AS key
  FROM "ProjectEngagement"
  WHERE "roleId" IS NULL
) m
WHERE e."id" = m."id" AND m.key IS NOT NULL;
