-- Zero-cost plan, Phases 0 and 1: notifications, background job runs, email
-- preferences and calendar feed (Phase 0); project dates/profile, checklist
-- due rules, default owner roles and key people (Phase 1). Additive only:
-- no existing value is changed except filling the new columns.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "calendarToken" TEXT,
ADD COLUMN     "emailAlerts" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailDigest" BOOLEAN;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "endDate" TIMESTAMP(3),
ADD COLUMN     "practiceArea" TEXT,
ADD COLUMN     "projectType" TEXT,
ADD COLUMN     "startDate" TIMESTAMP(3),
ADD COLUMN     "technology" TEXT;

-- AlterTable
ALTER TABLE "ChecklistItem" ADD COLUMN     "dueAnchor" TEXT,
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "notApplicableFor" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "ownerRole" TEXT;

-- AlterTable
ALTER TABLE "ChecklistTemplateItem" ADD COLUMN     "dueAnchor" TEXT,
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "notApplicableFor" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "ownerRole" TEXT;

-- AlterTable
ALTER TABLE "ProjectEngagement" ADD COLUMN     "keyRoles" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "href" TEXT,
    "dedupeKey" TEXT,
    "readAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobRun" (
    "id" TEXT NOT NULL,
    "job" TEXT NOT NULL,
    "runKey" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'schedule',
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "message" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "JobRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_projectId_idx" ON "Notification"("projectId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "JobRun_startedAt_idx" ON "JobRun"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobRun_job_runKey_key" ON "JobRun"("job", "runKey");

-- CreateIndex
CREATE UNIQUE INDEX "User_calendarToken_key" ON "User"("calendarToken");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Same lockdown as 20261027120000_enable_rls_lockdown for the new tables. No
-- policies: the app connects as the table owner.
ALTER TABLE "Notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "JobRun" ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Default due rules, owner roles and profile exclusions. Mirrors
-- defaultRuleFor() and defaultNotApplicableFor() in lib/schedule.ts. Applied
-- to the template and to existing projects' items, so Setup can schedule
-- projects created before this migration too. Recurring items get an owner
-- role but no due rule.
-- ---------------------------------------------------------------------------

CREATE TEMP TABLE "_stage_rule" ("type" TEXT, "stage" TEXT, "anchor" TEXT, "offset" INTEGER);
INSERT INTO "_stage_rule" VALUES
  ('PM', 'Initiation', 'START', 7),
  ('PM', 'Planning', 'START', 21),
  ('PM', 'Kickoff', 'START', 28),
  ('PM', 'Development', 'END', -14),
  ('PM', 'Release', 'END', -7),
  ('PM', 'Closing', 'END', 14),
  ('DELIVERY_QA', 'Test Planning', 'START', 28),
  ('DELIVERY_QA', 'Functional Testing', 'END', -21),
  ('DELIVERY_QA', 'Device Testing', 'END', -21),
  ('DELIVERY_QA', 'Regression', 'END', -14),
  ('DELIVERY_QA', 'UAT', 'END', -10),
  ('DEVOPS', 'Infrastructure', 'START', 21),
  ('DEVOPS', 'CI/CD', 'START', 35),
  ('DEVOPS', 'Security', 'START', 42),
  ('DEVOPS', 'Monitoring', 'END', -14),
  ('CREATIVE_XR', 'Storyboard', 'START', 14),
  ('CREATIVE_XR', 'UX', 'START', 28),
  ('CREATIVE_XR', 'Assets', 'START', 35),
  ('CREATIVE_XR', '3D', 'START', 42),
  ('CREATIVE_XR', 'XR Validation', 'END', -21),
  ('DEV', 'Development Readiness', 'START', 21),
  ('DEV', 'Development Execution', 'END', -21),
  ('DEV', 'Quality Gate', 'END', -14),
  ('DEV', 'Development Completion', 'END', -7);

CREATE TEMP TABLE "_text_rule" ("type" TEXT, "prefix" TEXT, "anchor" TEXT, "offset" INTEGER);
INSERT INTO "_text_rule" VALUES
  ('DEVOPS', 'Deploy release candidate to UAT', 'END', -14),
  ('DEVOPS', 'Schedule and execute production deployment', 'END', -3),
  ('DEVOPS', 'Run SAST/DAST', 'END', -14);

CREATE TEMP TABLE "_owner_rule" ("type" TEXT, "role" TEXT);
INSERT INTO "_owner_rule" VALUES
  ('PM', 'PM'), ('DELIVERY_QA', 'QA_LEAD'), ('DEVOPS', 'DEVOPS'), ('CREATIVE_XR', 'CREATIVE_LEAD'), ('DEV', 'TECH_LEAD');

CREATE TEMP TABLE "_na_rule" ("type" TEXT, "prefix" TEXT, "types" TEXT[]);
INSERT INTO "_na_rule" VALUES
  ('PM', 'Submit and obtain platform/app-store certification', ARRAY['WEBXR']),
  ('CREATIVE_XR', 'Validate interactions and comfort on the target headsets', ARRAY['NON_XR']),
  ('CREATIVE_XR', 'Check the build against the store content and design guidelines', ARRAY['WEBXR', 'NON_XR']),
  ('DEVOPS', 'Validate build pipeline (Unity', ARRAY['NON_XR']);

-- Template
UPDATE "ChecklistTemplateItem" t SET "ownerRole" = o."role"
  FROM "_owner_rule" o WHERE t."type" = o."type" AND t."ownerRole" IS NULL;
UPDATE "ChecklistTemplateItem" t SET "dueAnchor" = r."anchor", "dueOffsetDays" = r."offset"
  FROM "_stage_rule" r WHERE t."type" = r."type" AND t."stage" = r."stage" AND NOT t."isRecurring" AND t."dueAnchor" IS NULL;
UPDATE "ChecklistTemplateItem" t SET "dueAnchor" = r."anchor", "dueOffsetDays" = r."offset"
  FROM "_text_rule" r WHERE t."type" = r."type" AND starts_with(t."itemText", r."prefix") AND NOT t."isRecurring";
UPDATE "ChecklistTemplateItem" t SET "notApplicableFor" = n."types"
  FROM "_na_rule" n WHERE t."type" = n."type" AND starts_with(t."itemText", n."prefix");

-- Existing projects' items (custom and Presales-stage items included: the
-- stage rule only matches template stages, so Presales items get no date).
UPDATE "ChecklistItem" i SET "ownerRole" = o."role"
  FROM "_owner_rule" o WHERE i."type" = o."type" AND i."ownerRole" IS NULL;
UPDATE "ChecklistItem" i SET "dueAnchor" = r."anchor", "dueOffsetDays" = r."offset"
  FROM "_stage_rule" r WHERE i."type" = r."type" AND i."stage" = r."stage" AND NOT i."isRecurring" AND i."dueAnchor" IS NULL;
UPDATE "ChecklistItem" i SET "dueAnchor" = r."anchor", "dueOffsetDays" = r."offset"
  FROM "_text_rule" r WHERE i."type" = r."type" AND starts_with(i."itemText", r."prefix") AND NOT i."isRecurring";
UPDATE "ChecklistItem" i SET "notApplicableFor" = n."types"
  FROM "_na_rule" n WHERE i."type" = n."type" AND starts_with(i."itemText", n."prefix");

DROP TABLE "_stage_rule", "_text_rule", "_owner_rule", "_na_rule";
