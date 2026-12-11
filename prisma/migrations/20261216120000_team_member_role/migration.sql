-- Team member: BS23 staff who aren't PMs. On its own migration because a new
-- enum value can't be used in the transaction that adds it.
ALTER TYPE "Role" ADD VALUE 'TEAM_MEMBER';
