-- Portal settings (Admin → Portal settings): one row per key; no row = default.
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "AppSetting" ENABLE ROW LEVEL SECURITY;
