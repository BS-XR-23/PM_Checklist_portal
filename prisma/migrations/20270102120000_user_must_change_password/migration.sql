-- Reset password makes the next sign-in choose a new password. Existing
-- accounts aren't affected (false).
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
