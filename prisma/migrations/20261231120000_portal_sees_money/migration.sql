-- User access step 2c (docs/USER_ACCESS_PLAN.md §4, §5): the "Sees money" tick.
-- Super Admin, Admin and Management start with it, so nobody loses money they
-- see today; a Super Admin can take it away from an Admin or Management, and
-- give it to a Project user. A Super Admin always sees money and a Guest never
-- does, whatever the column says (lib/access-core.ts).
ALTER TABLE "User" ADD COLUMN "seesMoney" BOOLEAN NOT NULL DEFAULT false;

UPDATE "User" SET "seesMoney" = true WHERE "level" IN ('SUPER_ADMIN', 'ADMIN', 'MANAGEMENT');

-- Step 2b's insert-only fill-in for a row created with only an old role (seed
-- and one-off scripts) also gives the levels above their money.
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
    NEW."seesMoney" := NEW."seesMoney" OR NEW."role" IN ('ADMIN', 'TPM', 'PROGRAM_MANAGER');
  END IF;
  RETURN NEW;
END $$;
