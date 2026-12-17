-- Sign-in limit: wrong-password counters per account and per address.
CREATE TABLE "LoginAttempt" (
    "key" TEXT NOT NULL,
    "failures" INTEGER NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "resetAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoginAttempt_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "LoginAttempt_resetAt_idx" ON "LoginAttempt"("resetAt");

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "LoginAttempt" ENABLE ROW LEVEL SECURITY;
