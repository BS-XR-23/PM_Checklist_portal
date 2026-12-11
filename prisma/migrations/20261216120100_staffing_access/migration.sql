-- Memberships the staffing plan makes and ends (lib/staffing-access.ts).
ALTER TABLE "ProjectMembership" ADD COLUMN "viaStaffing" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectMembership" ADD COLUMN "accessCustomized" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectMembership" ADD COLUMN "statusReportCopy" BOOLEAN NOT NULL DEFAULT false;
