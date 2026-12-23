-- User access step 2a (docs/USER_ACCESS_PLAN.md §10): portal levels, the
-- "Presales & clients" tick and project roles, filled in from today's roles.
-- Access is read from these from now on. The old role columns stay, and the
-- Portal accounts screens still set them, so two triggers keep the new
-- columns in step until step 2b replaces those screens and drops them.

CREATE TYPE "PortalLevel" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'MANAGEMENT', 'PROJECT_USER', 'GUEST');
CREATE TYPE "ProjectAccessRole" AS ENUM ('PM', 'TECH_LEAD', 'MEMBER', 'VIEWER');

ALTER TABLE "User"
  ADD COLUMN "level" "PortalLevel" NOT NULL DEFAULT 'GUEST',
  ADD COLUMN "presalesAccess" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ProjectMembership" ADD COLUMN "accessRole" "ProjectAccessRole" NOT NULL DEFAULT 'VIEWER';

-- Keep the new columns in step with the old role while it's still the one written.
CREATE FUNCTION "user_level_from_role"() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW."level" := CASE NEW."role"
    WHEN 'ADMIN' THEN 'SUPER_ADMIN'
    WHEN 'TPM' THEN 'ADMIN'
    WHEN 'PROGRAM_MANAGER' THEN 'MANAGEMENT'
    WHEN 'PM' THEN 'PROJECT_USER'
    WHEN 'TEAM_MEMBER' THEN 'PROJECT_USER'
    ELSE 'GUEST'
  END::"PortalLevel";
  NEW."presalesAccess" := NEW."role" IN ('ADMIN', 'TPM', 'PM');
  RETURN NEW;
END $$;
CREATE TRIGGER "user_level_from_role" BEFORE INSERT OR UPDATE OF "role" ON "User"
  FOR EACH ROW EXECUTE FUNCTION "user_level_from_role"();

CREATE FUNCTION "membership_access_role_from_role"() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW."accessRole" := CASE NEW."role"
    WHEN 'PM' THEN 'PM'
    WHEN 'TEAM_MEMBER' THEN 'MEMBER'
    ELSE 'VIEWER'
  END::"ProjectAccessRole";
  RETURN NEW;
END $$;
CREATE TRIGGER "membership_access_role_from_role" BEFORE INSERT OR UPDATE OF "role" ON "ProjectMembership"
  FOR EACH ROW EXECUTE FUNCTION "membership_access_role_from_role"();

-- Fill in every existing row (each update fires its trigger).
UPDATE "User" SET "role" = "role";
UPDATE "ProjectMembership" SET "role" = "role";

-- Guests only read: a client's or guest's Write on an area becomes Read full.
UPDATE "ModulePermission" mp SET "access" = 'READ_FULL'
  FROM "ProjectMembership" m
  WHERE mp."membershipId" = m."id" AND m."accessRole" = 'VIEWER' AND mp."access" = 'WRITE';
