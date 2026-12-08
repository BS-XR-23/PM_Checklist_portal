-- Cleanup (plan doc "Cleanup" tab, decisions of 9 Dec 2026). Removes what
-- the portal no longer uses and folds duplicates together:
--   C1/C2/C3  Budget Tracker, the role rate card, planned man-days, planned
--             story points and the Budget-only CR rate
--   C4        four empty linking tables (milestone dependencies,
--             milestone/release <-> sprint, release <-> WBS task)
--   C5        checklist item links to milestone / WBS task / sprint
--   C6        program oversight
--   C7        monthly engagement intensity
--   C10       retired module names and the old checklist link on payments
--   M2        checkpoint labels on checklist items and the template
--   M7        Escalations tab -> an escalation flag on risks and action items
--   S2        PM Plan reference links
-- Back up first: the dropped columns and tables are not recoverable.

-- Access rows for modules that no longer exist, so the enum can be rebuilt.
DELETE FROM "ModulePermission" WHERE "module"::text IN ('BUDGET_TRACKER', 'ENGINEERING_CHECKLIST', 'QA_CHECKLIST');

-- AlterEnum
BEGIN;
CREATE TYPE "ModuleName_new" AS ENUM ('DASHBOARD', 'PM_CHECKLIST', 'DEVOPS_CHECKLIST', 'CREATIVE_XR_CHECKLIST', 'DELIVERY_QA_CHECKLIST', 'MILESTONES', 'RISK_REGISTER', 'CR_LOG', 'PM_PLAN', 'DECISION_LOG', 'ACTION_ITEMS', 'DELIVERY', 'DEPENDENCIES', 'DEV_CHECKLIST', 'RELEASE', 'UAT');
ALTER TABLE "ModulePermission" ALTER COLUMN "module" TYPE "ModuleName_new" USING ("module"::text::"ModuleName_new");
ALTER TYPE "ModuleName" RENAME TO "ModuleName_old";
ALTER TYPE "ModuleName_new" RENAME TO "ModuleName";
DROP TYPE "ModuleName_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "ChecklistItem" DROP CONSTRAINT "ChecklistItem_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "ChecklistItem" DROP CONSTRAINT "ChecklistItem_sprintId_fkey";

-- DropForeignKey
ALTER TABLE "ChecklistItem" DROP CONSTRAINT "ChecklistItem_wbsTaskId_fkey";

-- DropForeignKey
ALTER TABLE "EscalationItem" DROP CONSTRAINT "EscalationItem_createdById_fkey";

-- DropForeignKey
ALTER TABLE "EscalationItem" DROP CONSTRAINT "EscalationItem_projectId_fkey";

-- DropForeignKey
ALTER TABLE "MilestoneDependency" DROP CONSTRAINT "MilestoneDependency_blockedMilestoneId_fkey";

-- DropForeignKey
ALTER TABLE "MilestoneDependency" DROP CONSTRAINT "MilestoneDependency_blockingMilestoneId_fkey";

-- DropForeignKey
ALTER TABLE "MilestonePayment" DROP CONSTRAINT "MilestonePayment_checklistItemId_fkey";

-- DropForeignKey
ALTER TABLE "MilestoneSprint" DROP CONSTRAINT "MilestoneSprint_milestoneId_fkey";

-- DropForeignKey
ALTER TABLE "MilestoneSprint" DROP CONSTRAINT "MilestoneSprint_sprintId_fkey";

-- DropForeignKey
ALTER TABLE "Person" DROP CONSTRAINT "Person_roleRateId_fkey";

-- DropForeignKey
ALTER TABLE "PmPlanLink" DROP CONSTRAINT "PmPlanLink_pmPlanId_fkey";

-- DropForeignKey
ALTER TABLE "ProgramOversight" DROP CONSTRAINT "ProgramOversight_programManagerId_fkey";

-- DropForeignKey
ALTER TABLE "ProgramOversight" DROP CONSTRAINT "ProgramOversight_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectEngagementMonth" DROP CONSTRAINT "ProjectEngagementMonth_engagementId_fkey";

-- DropForeignKey
ALTER TABLE "ReleaseSprint" DROP CONSTRAINT "ReleaseSprint_releaseId_fkey";

-- DropForeignKey
ALTER TABLE "ReleaseSprint" DROP CONSTRAINT "ReleaseSprint_sprintId_fkey";

-- DropForeignKey
ALTER TABLE "ReleaseWbsTask" DROP CONSTRAINT "ReleaseWbsTask_releaseId_fkey";

-- DropForeignKey
ALTER TABLE "ReleaseWbsTask" DROP CONSTRAINT "ReleaseWbsTask_wbsTaskId_fkey";

-- DropIndex
DROP INDEX "MilestonePayment_checklistItemId_key";

-- AlterTable
ALTER TABLE "ActionItem" ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalatedBy" TEXT,
ADD COLUMN     "escalationNote" TEXT;

-- AlterTable
ALTER TABLE "ChecklistItem" DROP COLUMN "milestoneId",
DROP COLUMN "milestoneName",
DROP COLUMN "sprintId",
DROP COLUMN "wbsTaskId";

-- AlterTable
ALTER TABLE "ChecklistTemplateItem" DROP COLUMN "milestoneName";

-- AlterTable
ALTER TABLE "MilestonePayment" DROP COLUMN "checklistItemId";

-- AlterTable
ALTER TABLE "Person" DROP COLUMN "roleRateId";

-- AlterTable
ALTER TABLE "Project" DROP COLUMN "crRate",
DROP COLUMN "plannedManDays",
DROP COLUMN "plannedStoryPoints";

-- AlterTable
ALTER TABLE "RiskItem" ADD COLUMN     "escalatedAt" TIMESTAMP(3),
ADD COLUMN     "escalatedBy" TEXT,
ADD COLUMN     "escalationNote" TEXT;

-- DropTable
DROP TABLE "EscalationItem";

-- DropTable
DROP TABLE "MilestoneDependency";

-- DropTable
DROP TABLE "MilestoneSprint";

-- DropTable
DROP TABLE "PmPlanLink";

-- DropTable
DROP TABLE "ProgramOversight";

-- DropTable
DROP TABLE "ProjectEngagementMonth";

-- DropTable
DROP TABLE "ReleaseSprint";

-- DropTable
DROP TABLE "ReleaseWbsTask";

-- DropTable
DROP TABLE "RoleRate";

