-- Roadmap P5.6: lessons learned become one row each, tagged, for the lessons
-- library. A new table, and the lessons already written on closing forms are
-- copied into it. ProjectClosure.lessonsLearned stays as it was, unread.

-- CreateTable
CREATE TABLE "Lesson" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "tags" TEXT[],
    "internal" BOOLEAN NOT NULL DEFAULT false,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lesson_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lesson_projectId_createdAt_idx" ON "Lesson"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "Lesson" ADD CONSTRAINT "Lesson_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One lesson per line of the old text, without its bullet or number. A short
-- line ending in ":" is a heading ("What went wrong:") and goes in front of
-- each line under it, which means little without it. The lessons have no tag yet; the
-- library's "No tag yet" filter finds them.
WITH lines AS (
    SELECT c."projectId", c."updatedBy", c."updatedAt", t.n,
           btrim(regexp_replace(t.line, '^\s*([-*•–]|\d{1,2}[.)])\s+', ''), E' \t\r') AS txt
    FROM "ProjectClosure" c
    CROSS JOIN LATERAL regexp_split_to_table(c."lessonsLearned", '\n') WITH ORDINALITY AS t(line, n)
), marked AS (
    SELECT *, (txt LIKE '%:' AND length(txt) <= 80) AS heading,
           count(*) FILTER (WHERE txt LIKE '%:' AND length(txt) <= 80) OVER (PARTITION BY "projectId" ORDER BY n) AS part
    FROM lines WHERE txt <> ''
), grouped AS (
    SELECT *, first_value(txt) OVER (PARTITION BY "projectId", part ORDER BY n) AS title
    FROM marked
)
INSERT INTO "Lesson" ("id", "projectId", "text", "tags", "createdBy", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, "projectId", CASE WHEN part > 0 THEN title || ' ' || txt ELSE txt END, ARRAY[]::TEXT[],
       COALESCE("updatedBy", 'Closing form'), "updatedAt" + n * INTERVAL '1 millisecond', CURRENT_TIMESTAMP
FROM grouped
WHERE NOT heading;
