-- Roadmap P1.5: status and closing reports can be kept in Supabase Storage,
-- like evidence files. Existing rows stay in the database (storage 'db')
-- until the "file-storage" job moves them; it clears docx only after the
-- copy in Storage has been read back and compared.
ALTER TABLE "StatusReport"
  ALTER COLUMN "docx" DROP NOT NULL,
  ADD COLUMN "storage" TEXT NOT NULL DEFAULT 'db',
  ADD COLUMN "storageKey" TEXT,
  ADD COLUMN "size" INTEGER;

ALTER TABLE "ClosingReport"
  ALTER COLUMN "docx" DROP NOT NULL,
  ADD COLUMN "storage" TEXT NOT NULL DEFAULT 'db',
  ADD COLUMN "storageKey" TEXT,
  ADD COLUMN "size" INTEGER;
