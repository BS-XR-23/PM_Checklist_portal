-- User access step 2b (docs/USER_ACCESS_PLAN.md §10): the Portal accounts
-- screens and the Team tab now set level, ticks and project roles directly,
-- so the old role no longer drives them.

-- The "View all projects" tick.
ALTER TABLE "User" ADD COLUMN "viewAllProjects" BOOLEAN NOT NULL DEFAULT false;

-- Step 2a's triggers copied the old role into level, presalesAccess and
-- accessRole on every insert and every role change. A role change no longer
-- means anything, so they now only fill in a row created with an old role and
-- nothing else (seed and one-off scripts, older tests); the app always writes
-- the new columns itself. The cleanup PR that removes the old role removes these.
DROP TRIGGER "user_level_from_role" ON "User";
DROP TRIGGER "membership_access_role_from_role" ON "ProjectMembership";

CREATE OR REPLACE FUNCTION "user_level_from_role"() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW."level" = 'GUEST' AND NEW."role" NOT IN ('CLIENT', 'LIMITED') THEN
    NEW."level" := CASE NEW."role"
      WHEN 'ADMIN' THEN 'SUPER_ADMIN'
      WHEN 'TPM' THEN 'ADMIN'
      WHEN 'PROGRAM_MANAGER' THEN 'MANAGEMENT'
      ELSE 'PROJECT_USER'
    END::"PortalLevel";
    NEW."presalesAccess" := NEW."presalesAccess" OR NEW."role" IN ('ADMIN', 'TPM', 'PM');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "user_level_from_role" BEFORE INSERT ON "User"
  FOR EACH ROW EXECUTE FUNCTION "user_level_from_role"();

CREATE OR REPLACE FUNCTION "membership_access_role_from_role"() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW."accessRole" = 'VIEWER' AND NEW."role" IN ('PM', 'TEAM_MEMBER') THEN
    NEW."accessRole" := CASE NEW."role" WHEN 'PM' THEN 'PM' ELSE 'MEMBER' END::"ProjectAccessRole";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "membership_access_role_from_role" BEFORE INSERT ON "ProjectMembership"
  FOR EACH ROW EXECUTE FUNCTION "membership_access_role_from_role"();
